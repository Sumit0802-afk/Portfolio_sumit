import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { KnowledgeChunk } from './chunker.js'
import { BUNDLED_KNOWLEDGE_CHUNKS } from './knowledgeFallback.js'
import { embedBatch, type ProviderConfig } from './providers.js'

export interface RetrievedChunk {
  id: string
  content: string
  similarity: number
  metadata: {
    title: string
    section: string
    source: string
    url: string
  }
}

interface VectorIndexRecord extends KnowledgeChunk {
  embedding: number[]
}

let memoryIndex: {
  key: string
  records: VectorIndexRecord[]
} | null = null

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length)
  if (len === 0) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom === 0 ? 0 : dot / denom
}

function loadKnowledgeChunks(): KnowledgeChunk[] {
  const candidates = [
    resolve(process.cwd(), 'data/portfolio-knowledge.json'),
    resolve(process.cwd(), 'api/_data/portfolio-knowledge.json'),
  ]
  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as { chunks?: KnowledgeChunk[] }
      if (Array.isArray(parsed.chunks) && parsed.chunks.length > 0) return parsed.chunks
    }
  }
  return BUNDLED_KNOWLEDGE_CHUNKS
}

function loadPrecomputedIndex(expectedKey: string): VectorIndexRecord[] | null {
  const precomputedPath = resolve(process.cwd(), 'api/_data/vector-index.json')
  if (!existsSync(precomputedPath)) return null
  try {
    const parsed = JSON.parse(readFileSync(precomputedPath, 'utf8')) as {
      providerKey?: string
      records?: VectorIndexRecord[]
    }
    if (parsed.providerKey === expectedKey && Array.isArray(parsed.records) && parsed.records.length > 0) {
      return parsed.records
    }
  } catch {
    // Fall back to runtime embedding
  }
  return null
}

async function getMemoryVectorIndex(config: ProviderConfig): Promise<VectorIndexRecord[]> {
  const cacheKey = `${config.provider}:${config.embeddingModel}`
  if (memoryIndex && memoryIndex.key === cacheKey) {
    return memoryIndex.records
  }

  const precomputed = loadPrecomputedIndex(cacheKey)
  if (precomputed) {
    memoryIndex = { key: cacheKey, records: precomputed }
    return precomputed
  }

  const chunks = loadKnowledgeChunks()
  const vectors = await embedBatch(
    chunks.map((c) => c.content),
    config,
  )
  const records: VectorIndexRecord[] = chunks.map((chunk, i) => ({
    ...chunk,
    embedding: vectors[i],
  }))
  memoryIndex = { key: cacheKey, records }
  return records
}

async function searchSupabaseVector(
  queryEmbedding: number[],
  topK: number,
  threshold: number,
): Promise<RetrievedChunk[] | null> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '')
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!supabaseUrl || !serviceKey) return null

  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/match_portfolio_chunks`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({
      query_embedding: queryEmbedding,
      match_threshold: threshold,
      match_count: topK,
    }),
  })

  if (!res.ok) {
    const detail = await res.text()
    throw new Error(`Supabase vector search failed (${res.status}): ${detail.slice(0, 200)}`)
  }

  const rows = (await res.json()) as {
    id: string
    content: string
    similarity: number
    metadata: { title?: string; section?: string; source?: string; url?: string }
  }[]

  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    similarity: row.similarity,
    metadata: {
      title: row.metadata?.title || 'Portfolio',
      section: row.metadata?.section || 'Portfolio',
      source: row.metadata?.source || 'portfolio',
      url: row.metadata?.url || '/',
    },
  }))
}

async function searchPinecone(
  queryEmbedding: number[],
  topK: number,
  threshold: number,
): Promise<RetrievedChunk[] | null> {
  const apiKey = process.env.PINECONE_API_KEY?.trim()
  const indexHost = process.env.PINECONE_INDEX_HOST?.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')
  if (!apiKey || !indexHost) return null

  const namespace = process.env.PINECONE_NAMESPACE?.trim() || 'portfolio'
  const res = await fetch(`https://${indexHost}/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Api-Key': apiKey,
    },
    body: JSON.stringify({
      namespace,
      vector: queryEmbedding,
      topK,
      includeMetadata: true,
    }),
  })

  if (!res.ok) {
    const detail = await res.text()
    throw new Error(`Pinecone query failed (${res.status}): ${detail.slice(0, 200)}`)
  }

  const data = (await res.json()) as {
    matches?: {
      id: string
      score: number
      metadata?: { content?: string; title?: string; section?: string; source?: string; url?: string }
    }[]
  }

  return (data.matches ?? [])
    .filter((m) => m.score >= threshold && m.metadata?.content)
    .map((m) => ({
      id: m.id,
      content: m.metadata!.content!,
      similarity: m.score,
      metadata: {
        title: m.metadata?.title || 'Portfolio',
        section: m.metadata?.section || 'Portfolio',
        source: m.metadata?.source || 'portfolio',
        url: m.metadata?.url || '/',
      },
    }))
}

export async function searchVectorStore(params: {
  queryEmbedding: number[]
  config: ProviderConfig
  topK?: number
  threshold?: number
}): Promise<{ backend: 'supabase' | 'pinecone' | 'local-vector'; chunks: RetrievedChunk[] }> {
  const topK = params.topK ?? 6
  const threshold = params.threshold ?? Number(process.env.RAG_SIMILARITY_THRESHOLD ?? '0.35')

  // 1. Supabase Vector (pgvector)
  const supabaseMatches = await searchSupabaseVector(params.queryEmbedding, topK, threshold)
  if (supabaseMatches !== null) {
    return { backend: 'supabase', chunks: supabaseMatches }
  }

  // 2. Pinecone Vector DB
  const pineconeMatches = await searchPinecone(params.queryEmbedding, topK, threshold)
  if (pineconeMatches !== null) {
    return { backend: 'pinecone', chunks: pineconeMatches }
  }

  // 3. Cached / Precomputed Cosine Vector Index (real embeddings + cosine similarity)
  const records = await getMemoryVectorIndex(params.config)
  const scored = records
    .map((record) => ({
      id: record.id,
      content: record.content,
      similarity: cosineSimilarity(params.queryEmbedding, record.embedding),
      metadata: {
        title: record.metadata.title,
        section: record.metadata.section,
        source: record.metadata.source,
        url: record.metadata.url,
      },
    }))
    .filter((item) => item.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK)

  return { backend: 'local-vector', chunks: scored }
}

