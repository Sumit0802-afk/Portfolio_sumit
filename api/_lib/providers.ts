import type { ChatHistoryTurn } from './security.js'

export type LlmProvider = 'gemini' | 'openai'

export interface ProviderConfig {
  provider: LlmProvider
  apiKey: string
  chatModel: string
  embeddingModel: string
}

export function resolveProviderConfig(): ProviderConfig | null {
  const geminiKey = process.env.GEMINI_API_KEY?.trim()
  if (geminiKey) {
    return {
      provider: 'gemini',
      apiKey: geminiKey,
      chatModel: process.env.GEMINI_CHAT_MODEL?.trim() || 'gemini-2.5-flash',
      embeddingModel: process.env.GEMINI_EMBEDDING_MODEL?.trim() || 'gemini-embedding-001',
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

// In-memory LRU/TTL cache for query embeddings so repeated questions skip an API round-trip.
const EMBEDDING_CACHE_MAX = 200
const EMBEDDING_CACHE_TTL_MS = 15 * 60 * 1000
const queryEmbeddingCache = new Map<string, { vector: number[]; savedAt: number }>()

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
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.embeddingModel)}:embedContent?key=${encodeURIComponent(config.apiKey)}`
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: `models/${config.embeddingModel}`,
        content: { parts: [{ text }] },
        taskType,
        outputDimensionality: 768,
      }),
    })
    if (!res.ok) {
      const detail = await res.text()
      throw new Error(`Gemini embedding error (${res.status}): ${detail.slice(0, 200)}`)
    }
    const data = (await res.json()) as { embedding?: { values?: number[] } }
    if (!data.embedding?.values?.length) {
      throw new Error('Gemini embedding response did not return vector values.')
    }
    vector = data.embedding.values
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
      throw new Error(`OpenAI embedding error (${res.status}): ${detail.slice(0, 200)}`)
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
        throw new Error(`Gemini batchEmbedContents error (${res.status}): ${detail.slice(0, 200)}`)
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
    throw new Error(`OpenAI batch embedding error (${res.status}): ${detail.slice(0, 200)}`)
  }
  const data = (await res.json()) as { data?: { embedding: number[]; index: number }[] }
  return (data.data ?? []).sort((a, b) => a.index - b.index).map((item) => item.embedding)
}

export async function streamAnswer(params: {
  config: ProviderConfig
  systemPrompt: string
  history: ChatHistoryTurn[]
  userPrompt: string
  onDelta: (chunk: string) => void
}): Promise<string> {
  const { config, systemPrompt, history, userPrompt, onDelta } = params

  if (config.provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.chatModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(config.apiKey)}`
    const contents = [
      ...history.map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }],
      })),
      { role: 'user', parts: [{ text: userPrompt }] },
    ]

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.2,
          topP: 0.85,
          maxOutputTokens: 650,
        },
      }),
    })

    if (!res.ok || !res.body) {
      const detail = await res.text()
      throw new Error(`Gemini generation error (${res.status}): ${detail.slice(0, 220)}`)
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
            candidates?: { content?: { parts?: { text?: string }[] } }[]
          }
          const parts = parsed.candidates?.[0]?.content?.parts ?? []
          for (const part of parts) {
            if (part.text) {
              fullText += part.text
              onDelta(part.text)
            }
          }
        } catch {
          // Ignore malformed partial SSE line
        }
      }
    }

    return fullText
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
      max_tokens: 650,
      stream: true,
    }),
  })

  if (!res.ok || !res.body) {
    const detail = await res.text()
    throw new Error(`OpenAI generation error (${res.status}): ${detail.slice(0, 220)}`)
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

  return fullText
}

