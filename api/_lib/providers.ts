import { existsSync, readFileSync, writeFileSync } from 'node:fs'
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

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta'
const DEFAULT_GEMINI_CHAT_MODEL = 'gemini-3.5-flash-lite'
const DEFAULT_GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001'
const MODEL_CACHE_TMP_PATH = '/tmp/portfolio-gemini-model-cache.json'
const DISCOVERY_TTL_MS = 60 * 60 * 1000
const EMBED_TIMEOUT_MS = 8000
const STREAM_TIMEOUT_MS = 20000
// A healthy model starts answering in 1-2 s. After this long without a first
// word the next model is started alongside, and whichever speaks first answers.
const HEDGE_AFTER_MS = 3000
// A model that failed or stalled is tried last for a while.
const COOLDOWN_MS = 2 * 60 * 1000
// Room for a full list (every project with its stack, every certificate with its
// link). Short answers still end early; this only stops long ones being cut off.
const MAX_OUTPUT_TOKENS = 2048
const SYNC_TIMEOUT_MS = 9000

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
  return DEFAULT_GEMINI_CHAT_MODEL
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
      embeddingModel: stripModelsPrefix(process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_GEMINI_EMBEDDING_MODEL),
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

// Module + /tmp cache for discovered & verified active models across serverless warm invocations
let discoveryCache: {
  keySuffix: string
  chatModels: string[]
  embedModels: string[]
  savedAt: number
} | null = null
const chatModelCooldown = new Map<string, number>()
let lastAnsweringModel: string | null = null
let workingGeminiEmbedModel: string | null = null
let tmpModelCacheLoaded = false

function loadTmpModelCache(keySuffix: string) {
  if (tmpModelCacheLoaded) return
  tmpModelCacheLoaded = true
  try {
    if (!existsSync(MODEL_CACHE_TMP_PATH)) return
    const parsed = JSON.parse(readFileSync(MODEL_CACHE_TMP_PATH, 'utf8')) as {
      keySuffix?: string
      embedModel?: string
      savedAt?: number
    }
    if (
      parsed.keySuffix === keySuffix &&
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt < DISCOVERY_TTL_MS
    ) {
      if (parsed.embedModel && !workingGeminiEmbedModel) workingGeminiEmbedModel = parsed.embedModel
    }
  } catch {
    // Ignore /tmp cache read errors
  }
}

function saveTmpModelCache(keySuffix: string) {
  try {
    writeFileSync(
      MODEL_CACHE_TMP_PATH,
      JSON.stringify({
        keySuffix,
        embedModel: workingGeminiEmbedModel,
        savedAt: Date.now(),
      }),
    )
  } catch {
    // Ignore read-only filesystem edge cases
  }
}

function scoreChatModel(id: string): number {
  const lower = id.toLowerCase()
  let score = 0
  if (lower.includes('flash-lite')) score += 115
  else if (lower.includes('flash')) score += 110
  if (lower.includes('2.5')) score += 45
  else if (lower.includes('2.0')) score += 35
  if (lower.includes('latest')) score += 5
  if (lower.includes('pro')) score -= 15
  if (lower.includes('exp')) score -= 40
  if (lower.includes('preview')) score -= 15
  return score
}

async function discoverGeminiModels(apiKey: string): Promise<{ chatModels: string[]; embedModels: string[] }> {
  const keySuffix = apiKey.slice(-8)
  if (discoveryCache && discoveryCache.keySuffix === keySuffix && Date.now() - discoveryCache.savedAt < DISCOVERY_TTL_MS) {
    return { chatModels: discoveryCache.chatModels, embedModels: discoveryCache.embedModels }
  }

  const res = await fetch(`${GEMINI_BASE_URL}/models?pageSize=100&key=${encodeURIComponent(apiKey)}`, {
    signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
  })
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

// In-memory LRU/TTL cache for query embeddings so repeated/similar questions skip an API round-trip.
const EMBEDDING_CACHE_MAX = 300
const EMBEDDING_CACHE_TTL_MS = 30 * 60 * 1000
const queryEmbeddingCache = new Map<string, { vector: number[]; savedAt: number }>()

async function geminiEmbedSingle(text: string, apiKey: string, model: string, taskType: string): Promise<number[]> {
  const endpoint = `${GEMINI_BASE_URL}/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(apiKey)}`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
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
  const normalizedText = text.trim().replace(/\s+/g, ' ')
  const cacheKey = `${config.provider}:${config.embeddingModel}:${taskType}:${normalizedText.toLowerCase()}`
  const cached = queryEmbeddingCache.get(cacheKey)
  if (cached && Date.now() - cached.savedAt < EMBEDDING_CACHE_TTL_MS) {
    // Refresh LRU recency
    queryEmbeddingCache.delete(cacheKey)
    queryEmbeddingCache.set(cacheKey, cached)
    return cached.vector
  }

  let vector: number[]
  if (config.provider === 'gemini') {
    const keySuffix = config.apiKey.slice(-8)
    loadTmpModelCache(keySuffix)
    const activeEmbedModel = workingGeminiEmbedModel || config.embeddingModel
    try {
      vector = await geminiEmbedSingle(normalizedText, config.apiKey, activeEmbedModel, taskType)
      workingGeminiEmbedModel = activeEmbedModel
    } catch (err) {
      if (err instanceof ProviderHttpError && err.status === 404) {
        const { embedModels } = await discoverGeminiModels(config.apiKey)
        const fallback = embedModels.find((m) => m !== activeEmbedModel)
        if (!fallback) throw err
        vector = await geminiEmbedSingle(normalizedText, config.apiKey, fallback, taskType)
        workingGeminiEmbedModel = fallback
        saveTmpModelCache(keySuffix)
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
      signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
      body: JSON.stringify({
        model: config.embeddingModel,
        input: normalizedText,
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
    const keySuffix = config.apiKey.slice(-8)
    loadTmpModelCache(keySuffix)
    const activeEmbedModel = workingGeminiEmbedModel || config.embeddingModel
    const results: number[][] = []
    const batchSize = 50
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize)
      const endpoint = `${GEMINI_BASE_URL}/models/${encodeURIComponent(activeEmbedModel)}:batchEmbedContents?key=${encodeURIComponent(config.apiKey)}`
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          requests: slice.map((text) => ({
            model: `models/${activeEmbedModel}`,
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
    workingGeminiEmbedModel = activeEmbedModel
    return results
  }

  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    signal: AbortSignal.timeout(12000),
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

function resolveThinkingConfig(model: string): Record<string, unknown> | undefined {
  const lower = model.toLowerCase()
  // Gemini 2.5 Flash / Flash-Lite support thinkingBudget: 0 to eliminate silent 10s+ thinking latency.
  if (lower.includes('2.5') && !lower.includes('pro')) {
    return { thinkingBudget: 0 }
  }
  // Gemini 3 models use thinkingLevel instead of thinkingBudget.
  if (lower.includes('gemini-3') || lower.includes('flash-latest')) {
    return { thinkingLevel: 'MINIMAL' }
  }
  return undefined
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
    temperature: 0,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  }
  if (includeThinkingConfig) {
    const thinkingCfg = resolveThinkingConfig(model)
    if (thinkingCfg) {
      generationConfig.thinkingConfig = thinkingCfg
    }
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
  signal: AbortSignal
  onDelta: (chunk: string) => void
}): Promise<{ text: string; ttftMs: number }> {
  const { apiKey, model, systemPrompt, history, userPrompt, includeThinkingConfig, signal, onDelta } = params
  const endpoint = `${GEMINI_BASE_URL}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`
  const startedAt = Date.now()
  let ttftMs = 0

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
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
          if (!ttftMs) ttftMs = Date.now() - startedAt
          fullText += chunk
          onDelta(chunk)
        }
      } catch {
        // Ignore malformed partial SSE line
      }
    }
  }

  // Fallback to non-streaming generateContent if SSE yielded no text
  if (!fullText.trim()) {
    const syncEndpoint = `${GEMINI_BASE_URL}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const syncRes = await fetch(syncEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(SYNC_TIMEOUT_MS)]),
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
      if (!ttftMs) ttftMs = Date.now() - startedAt
      fullText = text
      onDelta(text)
    }
  }

  return { text: fullText, ttftMs: ttftMs || Date.now() - startedAt }
}

// Asks Gemini models in order of preference without waiting for a stuck one:
// the next starts as soon as one fails, or after HEDGE_AFTER_MS of silence. The
// first to produce text gives the whole answer and the others are cancelled.
async function raceGeminiModels(params: {
  config: ProviderConfig
  systemPrompt: string
  history: ChatHistoryTurn[]
  userPrompt: string
  onDelta: (chunk: string) => void
}): Promise<{ text: string; model: string; ttftMs: number }> {
  const { config, systemPrompt, history, userPrompt, onDelta } = params
  const startedAt = Date.now()
  const preferred = [
    ...new Set([config.chatModel, 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite']),
  ]
  // The model that answered last goes first even after a hiccup: the others
  // may not work with this API key at all.
  const isCooling = (m: string) => m !== lastAnsweringModel && (chatModelCooldown.get(m) ?? 0) > startedAt
  const queue = [
    ...new Set([
      ...(lastAnsweringModel ? [lastAnsweringModel] : []),
      ...preferred.filter((m) => !isCooling(m)),
      ...preferred,
    ]),
  ]

  const deadline = AbortSignal.timeout(STREAM_TIMEOUT_MS)
  const running = new Map<string, AbortController>()
  let winner: string | null = null
  let ttftMs = 0
  let discovered = false
  let retried = false

  return new Promise((resolve, reject) => {
    let settled = false
    let hedgeTimer: ReturnType<typeof setTimeout> | undefined
    let lastError: unknown = new Error('Gemini generation failed across available models.')

    const fail = (err: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(hedgeTimer)
      for (const controller of running.values()) controller.abort()
      reject(err)
    }

    const attempt = async (model: string, signal: AbortSignal) => {
      const run = (includeThinkingConfig: boolean) =>
        tryGeminiStream({
          apiKey: config.apiKey,
          model,
          systemPrompt,
          history,
          userPrompt,
          includeThinkingConfig,
          signal,
          onDelta: (chunk) => {
            if (settled) return
            if (winner === null) {
              winner = model
              ttftMs = Date.now() - startedAt
              clearTimeout(hedgeTimer)
              for (const [other, controller] of running) {
                if (other === model) continue
                chatModelCooldown.set(other, Date.now() + COOLDOWN_MS)
                controller.abort()
              }
            }
            if (winner === model) onDelta(chunk)
          },
        })
      let result: { text: string }
      try {
        result = await run(true)
      } catch (err) {
        const rejectsThinking = err instanceof ProviderHttpError && err.status === 400 && resolveThinkingConfig(model)
        if (!rejectsThinking || winner !== null) throw err
        result = await run(false)
      }
      if (!result.text.trim()) throw new Error(`${model} returned no text.`)
      return result.text
    }

    const startNext = async () => {
      clearTimeout(hedgeTimer)
      if (settled || winner !== null) return
      if (queue.length === 0 && running.size === 0 && !discovered) {
        discovered = true
        const { chatModels } = await discoverGeminiModels(config.apiKey).catch(() => ({ chatModels: [] as string[] }))
        queue.push(...chatModels.filter((m) => !preferred.includes(m)).slice(0, 3))
      }
      const model = queue.shift()
      if (!model) {
        if (running.size > 0) return
        // Everything is overloaded: that often clears within a second.
        const busy = lastError instanceof ProviderHttpError && lastError.status >= 500
        if (!busy || retried) return fail(lastError)
        retried = true
        queue.push(...preferred.slice(0, 3))
        hedgeTimer = setTimeout(startNext, 1000)
        return
      }

      const controller = new AbortController()
      running.set(model, controller)
      hedgeTimer = setTimeout(startNext, HEDGE_AFTER_MS)

      attempt(model, AbortSignal.any([controller.signal, deadline])).then(
        (text) => {
          running.delete(model)
          if (settled || winner !== model) return
          settled = true
          lastAnsweringModel = model
          resolve({ text, model, ttftMs })
        },
        (err) => {
          running.delete(model)
          if (settled || (winner !== null && winner !== model)) return
          lastError = err
          console.warn('[api/chat] Model failed:', model, (err as Error).message)
          chatModelCooldown.set(model, Date.now() + COOLDOWN_MS)
          const badKey = err instanceof ProviderHttpError && (err.status === 401 || err.status === 403)
          if (winner === model || badKey || deadline.aborted) fail(err)
          else void startNext()
        },
      )
    }

    void startNext()
  })
}

export async function streamAnswer(params: {
  config: ProviderConfig
  systemPrompt: string
  history: ChatHistoryTurn[]
  userPrompt: string
  onDelta: (chunk: string) => void
}): Promise<{ text: string; model: string; ttftMs: number }> {
  const { config, systemPrompt, history, userPrompt, onDelta } = params

  if (config.provider === 'gemini') {
    return raceGeminiModels(params)
  }

  // OpenAI SSE streaming
  const startedAt = Date.now()
  let ttftMs = 0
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
    signal: AbortSignal.timeout(STREAM_TIMEOUT_MS),
    body: JSON.stringify({
      model: config.chatModel,
      messages,
      temperature: 0,
      max_tokens: MAX_OUTPUT_TOKENS,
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
          if (!ttftMs) ttftMs = Date.now() - startedAt
          fullText += token
          onDelta(token)
        }
      } catch {
        // Ignore partial chunk
      }
    }
  }

  return { text: fullText, model: config.chatModel, ttftMs: ttftMs || Date.now() - startedAt }
}
