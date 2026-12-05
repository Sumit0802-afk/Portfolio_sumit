import type { ChatHistoryTurn } from './security.js'

export type LlmProvider = 'gemini' | 'openai'

export interface ProviderConfig {
  provider: LlmProvider
  apiKey: string
  chatModel: string
  embeddingModel: string
}

export class ProviderHttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ProviderHttpError'
    this.status = status
  }
}

function stripModelsPrefix(name: string): string {
  return name.trim().replace(/^models\//i, '')
}

function resolveValidGeminiChatModel(raw?: string): string {
  const cleaned = raw ? stripModelsPrefix(raw) : ''
  if (/^(?:gemini|gemma)-[a-z0-9.-]+$/i.test(cleaned)) {
    return cleaned
  }
  if (cleaned) {
    console.warn('[api/_lib/providers] Ignoring invalid GEMINI_CHAT_MODEL override; using default model.')
  }
  return 'gemini-flash-latest'
}

export function resolveProviderConfig(): ProviderConfig | null {
  const geminiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GOOGLE_API_KEY
  )?.trim()
  if (geminiKey) {
    return {
      provider: 'gemini',
      apiKey: geminiKey,
      chatModel: resolveValidGeminiChatModel(process.env.GEMINI_CHAT_MODEL),
      embeddingModel: stripModelsPrefix(process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001'),
    }
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim()
  if (openaiKey) {
    return {
      provider: 'openai',
      apiKey: openaiKey,
      chatModel: process.env.OPENAI_CHAT_MODEL?.trim() || 'gpt-4o-mini',
      embeddingModel: process.env.OPENAI_EMBEDDING_MODEL?.trim() || 'text-embedding-3-small',
    }
  }

  return null
}

// Cache discovered Gemini models in memory for 1 hour so we automatically adapt
// to whichever active models the API key supports with zero recurring lookup latency.
const DISCOVERY_TTL_MS = 60 * 60 * 1000
let discoveryCache: {
  keySuffix: string
  chatModels: string[]
  embedModels: string[]
  savedAt: number
} | null = null
let workingGeminiChatModel: string | null = null

function scoreChatModel(id: string): number {
  const lower = id.toLowerCase()
  let score = 0
  if (lower.includes('flash')) score += 100
  if (lower.includes('hydrogen')) score += 90
  if (lower.includes('latest')) score += 40
  if (lower.includes('lite')) score -= 10
  if (lower.includes('pro')) score += 20
  if (lower.includes('exp')) score -= 35
  if (lower.includes('preview')) score -= 5

  // Prefer newer major/minor versions (e.g. 4, 3.8, 3.6, 3.5, 3, 2.5)
  const verMatch = lower.match(/(\d+(?:\.\d+)?)/)
  if (verMatch) {
    score += Number(verMatch[1]) * 15
  }
  return score
}

async function discoverGeminiModels(apiKey: string): Promise<{ chatModels: string[]; embedModels: string[] }> {
  const keySuffix = apiKey.slice(-8)
  if (discoveryCache && discoveryCache.keySuffix === keySuffix && Date.now() - discoveryCache.savedAt < DISCOVERY_TTL_MS) {
    return { chatModels: discoveryCache.chatModels, embedModels: discoveryCache.embedModels }
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(apiKey)}`,
  )
  if (!res.ok) {
    return { chatModels: [], embedModels: [] }
  }

  const data = (await res.json()) as {
    models?: { name?: string; supportedGenerationMethods?: string[] }[]
  }

  const excludedChatTokens = [
    'embedding',
    'aqa',
    'tts',
    'image',
    'imagen',
    'veo',
    'audio',
    'robotics',
    'computer-use',
    'deep-research',
  ]

  const chatModels: string[] = []
  const embedModels: string[] = []

  for (const m of data.models ?? []) {
    if (!m.name) continue
    const id = stripModelsPrefix(m.name)
    const lower = id.toLowerCase()
    const methods = m.supportedGenerationMethods ?? []

    if (methods.includes('embedContent')) {
      embedModels.push(id)
    }

    if (
      methods.includes('generateContent') &&
      (lower.startsWith('gemini-') || lower.startsWith('gemma-')) &&
      !excludedChatTokens.some((tok) => lower.includes(tok))
    ) {
      chatModels.push(id)
    }
  }

  chatModels.sort((a, b) => scoreChatModel(b) - scoreChatModel(a))
  embedModels.sort((a, b) => (b.includes('embedding-001') ? 1 : 0) - (a.includes('embedding-001') ? 1 : 0))

  discoveryCache = { keySuffix, chatModels, embedModels, savedAt: Date.now() }
  return { chatModels, embedModels }
}

// In-memory LRU/TTL cache for query embeddings so repeated questions skip an API round-trip.
const EMBEDDING_CACHE_MAX = 200
const EMBEDDING_CACHE_TTL_MS = 15 * 60 * 1000
const queryEmbeddingCache = new Map<string, { vector: number[]; savedAt: number }>()

async function geminiEmbedSingle(text: string, apiKey: string, model: string, taskType: string): Promise<number[]> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(apiKey)}`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${model}`,
      content: { parts: [{ text }] },
      taskType,
      outputDimensionality: 768,
    }),
  })
  if (!res.ok) {
    const detail = await res.text()
    throw new ProviderHttpError(res.status, `Gemini embedding error (${res.status}): ${detail.slice(0, 200)}`)
  }
  const data = (await res.json()) as { embedding?: { values?: number[] } }
  if (!data.embedding?.values?.length) {
    throw new Error('Gemini embedding response did not return vector values.')
  }
  return data.embedding.values
}

export async function embedText(
  text: string,
  config: ProviderConfig,
  taskType: 'RETRIEVAL_QUERY' | 'RETRIEVAL_DOCUMENT' = 'RETRIEVAL_QUERY',
): Promise<number[]> {
  const cacheKey = `${config.provider}:${config.embeddingModel}:${taskType}:${text}`
  const cached = queryEmbeddingCache.get(cacheKey)
  if (cached && Date.now() - cached.savedAt < EMBEDDING_CACHE_TTL_MS) {
    return cached.vector
  }

  let vector: number[]
  if (config.provider === 'gemini') {
    try {
      vector = await geminiEmbedSingle(text, config.apiKey, config.embeddingModel, taskType)
    } catch (err) {
      if (err instanceof ProviderHttpError && err.status === 404) {
        const { embedModels } = await discoverGeminiModels(config.apiKey)
        const fallback = embedModels.find((m) => m !== config.embeddingModel)
        if (!fallback) throw err
        vector = await geminiEmbedSingle(text, config.apiKey, fallback, taskType)
      } else {
        throw err
      }
    }
  } else {
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.embeddingModel,
        input: text,
        dimensions: 768,
      }),
    })
    if (!res.ok) {
      const detail = await res.text()
      throw new ProviderHttpError(res.status, `OpenAI embedding error (${res.status}): ${detail.slice(0, 200)}`)
    }
    const data = (await res.json()) as { data?: { embedding?: number[] }[] }
    const values = data.data?.[0]?.embedding
    if (!values?.length) {
      throw new Error('OpenAI embedding response did not return vector values.')
    }
    vector = values
  }

  if (queryEmbeddingCache.size >= EMBEDDING_CACHE_MAX) {
    const firstKey = queryEmbeddingCache.keys().next().value
    if (firstKey) queryEmbeddingCache.delete(firstKey)
  }
  queryEmbeddingCache.set(cacheKey, { vector, savedAt: Date.now() })
  return vector
}

export async function embedBatch(
  texts: string[],
  config: ProviderConfig,
): Promise<number[][]> {
  if (texts.length === 0) return []

  if (config.provider === 'gemini') {
    const results: number[][] = []
    const batchSize = 50
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize)
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.embeddingModel)}:batchEmbedContents?key=${encodeURIComponent(config.apiKey)}`
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: slice.map((text) => ({
            model: `models/${config.embeddingModel}`,
            content: { parts: [{ text }] },
            taskType: 'RETRIEVAL_DOCUMENT',
            outputDimensionality: 768,
          })),
        }),
      })
      if (!res.ok) {
        const detail = await res.text()
        throw new ProviderHttpError(res.status, `Gemini batchEmbedContents error (${res.status}): ${detail.slice(0, 200)}`)
      }
      const data = (await res.json()) as { embeddings?: { values?: number[] }[] }
      const vectors = data.embeddings?.map((e) => e.values ?? []) ?? []
      if (vectors.length !== slice.length) {
        throw new Error('Gemini batchEmbedContents count mismatch.')
      }
      results.push(...vectors)
    }
    return results
  }

  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.embeddingModel,
      input: texts,
      dimensions: 768,
    }),
  })
  if (!res.ok) {
    const detail = await res.text()
    throw new ProviderHttpError(res.status, `OpenAI batch embedding error (${res.status}): ${detail.slice(0, 200)}`)
  }
  const data = (await res.json()) as { data?: { embedding: number[]; index: number }[] }
  return (data.data ?? []).sort((a, b) => a.index - b.index).map((item) => item.embedding)
}

function supportsThinkingBudgetZero(model: string): boolean {
  const lower = model.toLowerCase()
  return (
    lower.includes('2.5') ||
    lower.includes('flash-latest') ||
    lower.includes('flash-lite-latest') ||
    lower.includes('gemini-3')
  )
}

function buildGeminiPayload(params: {
  model: string
  systemPrompt: string
  history: ChatHistoryTurn[]
  userPrompt: string
  includeThinkingConfig: boolean
}) {
  const { model, systemPrompt, history, userPrompt, includeThinkingConfig } = params
  const contents = [
    ...history.map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    })),
    { role: 'user', parts: [{ text: userPrompt }] },
  ]

  const generationConfig: Record<string, unknown> = {
    temperature: 0.2,
    topP: 0.85,
    maxOutputTokens: 700,
  }
  if (includeThinkingConfig && supportsThinkingBudgetZero(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 }
  }

  return {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig,
  }
}

function extractGeminiText(parsed: {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
}): string {
  const parts = parsed.candidates?.[0]?.content?.parts ?? []
  let text = ''
  for (const part of parts) {
    if (part.thought) continue
    if (part.text) text += part.text
  }
  return text
}

async function tryGeminiStream(params: {
  apiKey: string
  model: string
  systemPrompt: string
  history: ChatHistoryTurn[]
  userPrompt: string
  includeThinkingConfig: boolean
  onDelta: (chunk: string) => void
}): Promise<string> {
  const { apiKey, model, systemPrompt, history, userPrompt, includeThinkingConfig, onDelta } = params
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`
  const abortController = new AbortController()
  const requestTimeout = setTimeout(() => abortController.abort(new Error('Gemini stream timeout')), 15000)

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: abortController.signal,
      body: JSON.stringify(
        buildGeminiPayload({ model, systemPrompt, history, userPrompt, includeThinkingConfig }),
      ),
    })

    if (!res.ok || !res.body) {
      const detail = await res.text()
      throw new ProviderHttpError(res.status, `Gemini generation error (${res.status}): ${detail.slice(0, 220)}`)
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let fullText = ''

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const raw = line.slice(5).trim()
        if (!raw || raw === '[DONE]') continue
        try {
          const parsed = JSON.parse(raw) as {
            candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
          }
          const chunk = extractGeminiText(parsed)
          if (chunk) {
            fullText += chunk
            onDelta(chunk)
          }
        } catch {
          // Ignore malformed partial SSE line
        }
      }
    }

    // Fallback to non-streaming generateContent if SSE returned empty
    if (!fullText.trim()) {
      const syncEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
      const syncRes = await fetch(syncEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify(
          buildGeminiPayload({ model, systemPrompt, history, userPrompt, includeThinkingConfig }),
        ),
      })
      if (!syncRes.ok) {
        const detail = await syncRes.text()
        throw new ProviderHttpError(syncRes.status, `Gemini generateContent error (${syncRes.status}): ${detail.slice(0, 220)}`)
      }
      const data = (await syncRes.json()) as {
        candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
      }
      const text = extractGeminiText(data)
      if (text) {
        fullText = text
        onDelta(text)
      }
    }

    return fullText
  } finally {
    clearTimeout(requestTimeout)
  }
}

export async function streamAnswer(params: {
  config: ProviderConfig
  systemPrompt: string
  history: ChatHistoryTurn[]
  userPrompt: string
  onDelta: (chunk: string) => void
}): Promise<{ text: string; model: string }> {
  const { config, systemPrompt, history, userPrompt, onDelta } = params

  if (config.provider === 'gemini') {
    const initialCandidates = Array.from(
      new Set(
        [
          workingGeminiChatModel,
          config.chatModel,
          'gemini-flash-latest',
          'gemini-2.5-flash',
          'gemini-2.5-flash-lite',
        ].filter((m): m is string => Boolean(m)),
      ),
    )

    const tried = new Set<string>()
    let lastError: unknown = null

    const attemptModel = async (model: string): Promise<{ text: string; model: string } | null> => {
      if (tried.has(model)) return null
      tried.add(model)

      let emitted = false
      const safeDelta = (chunk: string) => {
        emitted = true
        onDelta(chunk)
      }

      try {
        const text = await tryGeminiStream({
          apiKey: config.apiKey,
          model,
          systemPrompt,
          history,
          userPrompt,
          includeThinkingConfig: true,
          onDelta: safeDelta,
        })
        if (text.trim()) {
          workingGeminiChatModel = model
          return { text, model }
        }
      } catch (err) {
        if (!emitted && err instanceof ProviderHttpError && err.status === 400 && supportsThinkingBudgetZero(model)) {
          try {
            const retryText = await tryGeminiStream({
              apiKey: config.apiKey,
              model,
              systemPrompt,
              history,
              userPrompt,
              includeThinkingConfig: false,
              onDelta: safeDelta,
            })
            if (retryText.trim()) {
              workingGeminiChatModel = model
              return { text: retryText, model }
            }
          } catch (retryErr) {
            lastError = retryErr
          }
        } else {
          lastError = err
        }

        if (emitted) throw lastError
        if (lastError instanceof ProviderHttpError && (lastError.status === 401 || lastError.status === 403)) {
          throw lastError
        }
      }
      return null
    }

    for (const model of initialCandidates) {
      const result = await attemptModel(model)
      if (result) return result
    }

    // Dynamically discover active generateContent models supported by this exact API key
    const { chatModels } = await discoverGeminiModels(config.apiKey)
    for (const model of chatModels.slice(0, 6)) {
      const result = await attemptModel(model)
      if (result) return result
    }

    throw lastError instanceof Error ? lastError : new Error('Gemini generation failed across available models.')
  }

  // OpenAI SSE streaming
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: userPrompt },
  ]

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.chatModel,
      messages,
      temperature: 0.2,
      max_tokens: 800,
      stream: true,
    }),
  })

  if (!res.ok || !res.body) {
    const detail = await res.text()
    throw new ProviderHttpError(res.status, `OpenAI generation error (${res.status}): ${detail.slice(0, 220)}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let fullText = ''

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const raw = line.slice(5).trim()
      if (!raw || raw === '[DONE]') continue
      try {
        const parsed = JSON.parse(raw) as {
          choices?: { delta?: { content?: string } }[]
        }
        const token = parsed.choices?.[0]?.delta?.content
        if (token) {
          fullText += token
          onDelta(token)
        }
      } catch {
        // Ignore partial chunk
      }
    }
  }

  return { text: fullText, model: config.chatModel }
}
