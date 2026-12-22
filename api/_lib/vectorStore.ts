import { existsSync, readFileSync, writeFileSync } from 'node:fs'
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

const TMP_VECTOR_INDEX_PATH = '/tmp/portfolio-vector-index.json'
const REMOTE_VECTOR_TIMEOUT_MS = 8000

let cachedKnowledgeChunks: KnowledgeChunk[] | null = null
let memoryIndex: {
  key: string
  records: VectorIndexRecord[]
  norms: number[]
} | null = null
let memoryIndexPromise: Promise<{ key: string; records: VectorIndexRecord[]; norms: number[] }> | null = null

export function hasRemoteVectorStore(): boolean {
  const hasSupabase = Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim())
  const hasPinecone = Boolean(process.env.PINECONE_API_KEY?.trim() && process.env.PINECONE_INDEX_HOST?.trim())
  return hasSupabase || hasPinecone
}

function vectorNorm(v: number[]): number {
  let sum = 0
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i]
  return Math.sqrt(sum)
}

function cosineWithNorms(a: number[], normA: number, b: number[], normB: number): number {
  const len = Math.min(a.length, b.length)
  if (len === 0 || normA === 0 || normB === 0) return 0
  let dot = 0
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i]
  }
  return dot / (normA * normB)
}

function loadKnowledgeChunks(): KnowledgeChunk[] {
  if (cachedKnowledgeChunks) return cachedKnowledgeChunks
  const candidates = [
    resolve(process.cwd(), 'data/portfolio-knowledge.json'),
    resolve(process.cwd(), 'api/_data/portfolio-knowledge.json'),
  ]
  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as { chunks?: KnowledgeChunk[] }
        if (Array.isArray(parsed.chunks) && parsed.chunks.length > 0) {
          cachedKnowledgeChunks = parsed.chunks
          return parsed.chunks
        }
      } catch {
        // Ignore malformed disk file and fall back to bundled chunks
      }
    }
  }
  cachedKnowledgeChunks = BUNDLED_KNOWLEDGE_CHUNKS
  return BUNDLED_KNOWLEDGE_CHUNKS
}

function getChunksFingerprint(chunks: KnowledgeChunk[]): string {
  return `${chunks.length}:${chunks[0]?.contentHash ?? '0'}:${chunks[chunks.length - 1]?.contentHash ?? '0'}`
}

function loadPrecomputedIndex(expectedKey: string): VectorIndexRecord[] | null {
  const candidates = [
    resolve(process.cwd(), 'api/_data/vector-index.json'),
    TMP_VECTOR_INDEX_PATH,
  ]
  const chunks = loadKnowledgeChunks()
  const fingerprint = getChunksFingerprint(chunks)

  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as {
        providerKey?: string
        fingerprint?: string
        records?: VectorIndexRecord[]
      }
      if (
        parsed.providerKey === expectedKey &&
        (!parsed.fingerprint || parsed.fingerprint === fingerprint) &&
        Array.isArray(parsed.records) &&
        parsed.records.length === chunks.length
      ) {
        return parsed.records
      }
    } catch {
      // Fall back cleanly
    }
  }
  return null
}

async function getMemoryVectorIndex(config: ProviderConfig): Promise<{
  key: string
  records: VectorIndexRecord[]
  norms: number[]
}> {
  const cacheKey = `${config.provider}:${config.embeddingModel}`
  if (memoryIndex && memoryIndex.key === cacheKey) {
    return memoryIndex
  }

  if (memoryIndexPromise) {
    const resolved = await memoryIndexPromise
    if (resolved.key === cacheKey) return resolved
  }

  const buildPromise = (async () => {
    const precomputed = loadPrecomputedIndex(cacheKey)
    if (precomputed) {
      const indexEntry = {
        key: cacheKey,
        records: precomputed,
        norms: precomputed.map((r) => vectorNorm(r.embedding)),
      }
      memoryIndex = indexEntry
      return indexEntry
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
    const indexEntry = {
      key: cacheKey,
      records,
      norms: records.map((r) => vectorNorm(r.embedding)),
    }
    memoryIndex = indexEntry

    try {
      writeFileSync(
        TMP_VECTOR_INDEX_PATH,
        JSON.stringify({
          providerKey: cacheKey,
          fingerprint: getChunksFingerprint(chunks),
          records,
        }),
      )
    } catch {
      // Ignore read-only /tmp edge cases
    }

    return indexEntry
  })()

  memoryIndexPromise = buildPromise
  try {
    return await buildPromise
  } finally {
    if (memoryIndexPromise === buildPromise) {
      memoryIndexPromise = null
    }
  }
}

export async function warmLocalVectorIndex(config: ProviderConfig): Promise<void> {
  if (hasRemoteVectorStore()) return
  await getMemoryVectorIndex(config)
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
    signal: AbortSignal.timeout(REMOTE_VECTOR_TIMEOUT_MS),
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
    signal: AbortSignal.timeout(REMOTE_VECTOR_TIMEOUT_MS),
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

const QUERY_SYNONYMS: Record<string, string[]> = {
  dob: ['date', 'birth', 'february', '2006'],
  birthday: ['date', 'birth', 'february', '2006'],
  born: ['date', 'birth', 'february', '2006'],
  age: ['date', 'birth', '2006'],
  family: ['father', 'mother', 'satpal', 'bhanwari'],
  parents: ['father', 'mother', 'satpal', 'bhanwari'],
  father: ['satpal', 'singh'],
  mother: ['bhanwari', 'devi'],
  insta: ['instagram'],
  ig: ['instagram'],
  repo: ['github', 'repository'],
  repos: ['github', 'repository'],
  code: ['github', 'stack'],
  college: ['vit', 'university', 'education'],
  university: ['vit', 'education'],
  school: ['bhartiya', 'secondary', 'education'],
  hire: ['skills', 'projects', 'experience', 'certifications'],
  contact: ['email', 'whatsapp', 'github', 'linkedin', 'instagram'],
  links: ['github', 'linkedin', 'instagram', 'demo', 'portfolio'],
}

function extractQueryTerms(queryText?: string): string[] {
  if (!queryText) return []
  const stopWords = new Set(['what', 'who', 'where', 'when', 'how', 'does', 'did', 'is', 'are', 'the', 'and', 'for', 'with', 'about', 'tell', 'share', 'give', 'his', 'him', 'sumit', 'bhamu', 'your', 'can', 'you', 'me'])
  const baseTerms = queryText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w))
  const expanded = new Set<string>(baseTerms)
  for (const t of baseTerms) {
    const syns = QUERY_SYNONYMS[t]
    if (syns) {
      for (const s of syns) expanded.add(s)
    }
  }
  return Array.from(expanded)
}

function keywordOverlapBoost(terms: string[], content: string, title: string, section: string): number {
  if (terms.length === 0) return 0
  const haystack = `${section} ${title} ${content}`.toLowerCase()
  let hits = 0
  for (const term of terms) {
    if (haystack.includes(term)) hits++
  }
  return (hits / terms.length) * 0.08
}

export async function searchVectorStore(params: {
  queryEmbedding: number[]
  config: ProviderConfig
  queryText?: string
  topK?: number
  threshold?: number
  broadPortfolio?: boolean
}): Promise<{ backend: 'supabase' | 'pinecone' | 'local-vector'; chunks: RetrievedChunk[] }> {
  const broadPortfolio = Boolean(params.broadPortfolio)
  const topK = params.topK ?? (broadPortfolio ? 9 : 5)
  const threshold = params.threshold ?? Number(process.env.RAG_SIMILARITY_THRESHOLD ?? '0.35')

  // 1. Supabase Vector (pgvector)
  // SUPABASE_* is also used by the admin (messages, drafts). If the vector
  // table or RPC isn't set up there, fall through to the next backend instead
  // of breaking the chatbot.
  let supabaseMatches: RetrievedChunk[] | null = null
  try {
    supabaseMatches = await searchSupabaseVector(params.queryEmbedding, topK, threshold)
  } catch (err) {
    console.warn('[rag] Supabase vector search unavailable, using next backend:', (err as Error).message)
  }
  if (supabaseMatches !== null) {
    return { backend: 'supabase', chunks: supabaseMatches }
  }

  // 2. Pinecone Vector DB
  const pineconeMatches = await searchPinecone(params.queryEmbedding, topK, threshold)
  if (pineconeMatches !== null) {
    return { backend: 'pinecone', chunks: pineconeMatches }
  }

  // 3. Cached / Precomputed Cosine Vector Index (real embeddings + full-portfolio section coverage)
  const { records, norms } = await getMemoryVectorIndex(params.config)
  const qNorm = vectorNorm(params.queryEmbedding)
  const queryTerms = extractQueryTerms(params.queryText)

  const scored = records
    .map((record, idx) => {
      const cosine = cosineWithNorms(params.queryEmbedding, qNorm, record.embedding, norms[idx])
      const boost = keywordOverlapBoost(queryTerms, record.content, record.metadata.title, record.metadata.section)
      return {
        id: record.id,
        docId: record.metadata.docId,
        content: record.content,
        similarity: cosine,
        rankScore: cosine + boost,
        metadata: {
          title: record.metadata.title,
          section: record.metadata.section,
          source: record.metadata.source,
          url: record.metadata.url,
        },
      }
    })
    .filter((item) => item.similarity >= threshold || (queryTerms.length > 0 && item.rankScore >= threshold + 0.02))
    .sort((a, b) => b.rankScore - a.rankScore)

  if (!broadPortfolio) {
    return {
      backend: 'local-vector',
      chunks: scored.slice(0, topK).map(({ docId: _docId, rankScore: _rankScore, ...rest }) => rest),
    }
  }

  // Broad "about Sumit" / portfolio-wide question: pick top chunks across distinct sections/documents
  // so About, Education, Experience, Projects, Skills, Certifications, Contact, and Personal Details are all represented.
  const selected: typeof scored = []
  const usedIds = new Set<string>()
  const sectionCount = new Map<string, number>()

  for (const item of scored) {
    if (selected.length >= topK) break
    const sec = item.metadata.section
    const limitForSection = sec === 'Projects' ? 2 : 1
    if ((sectionCount.get(sec) ?? 0) >= limitForSection) continue
    selected.push(item)
    usedIds.add(item.id)
    sectionCount.set(sec, (sectionCount.get(sec) ?? 0) + 1)
  }

  for (const item of scored) {
    if (selected.length >= topK) break
    if (usedIds.has(item.id)) continue
    selected.push(item)
    usedIds.add(item.id)
  }

  return {
    backend: 'local-vector',
    chunks: selected.map(({ docId: _docId, rankScore: _rankScore, ...rest }) => rest),
  }
}
