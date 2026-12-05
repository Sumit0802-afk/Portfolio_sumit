import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { embedBatch, resolveProviderConfig } from '../api/_lib/providers.ts'

const ROOT = process.cwd()

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return
  const raw = readFileSync(filePath, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) {
      process.env[key] = val
    }
  }
}

async function upsertSupabase(records) {
  const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '')
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!supabaseUrl || !serviceKey) return false

  const payload = records.map((r) => ({
    id: r.id,
    content: r.content,
    metadata: r.metadata,
    content_hash: r.contentHash,
    embedding: r.embedding,
    updated_at: new Date().toISOString(),
  }))

  const res = await fetch(`${supabaseUrl}/rest/v1/portfolio_chunks?on_conflict=id`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const detail = await res.text()
    throw new Error(`Supabase upsert failed (${res.status}): ${detail}`)
  }

  console.log(`Upserted ${records.length} vector chunks into Supabase (portfolio_chunks).`)
  return true
}

async function upsertPinecone(records) {
  const apiKey = process.env.PINECONE_API_KEY?.trim()
  const indexHost = process.env.PINECONE_INDEX_HOST?.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')
  if (!apiKey || !indexHost) return false

  const namespace = process.env.PINECONE_NAMESPACE?.trim() || 'portfolio'
  const vectors = records.map((r) => ({
    id: r.id,
    values: r.embedding,
    metadata: {
      ...r.metadata,
      content: r.content,
      contentHash: r.contentHash,
    },
  }))

  const res = await fetch(`https://${indexHost}/vectors/upsert`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Api-Key': apiKey,
    },
    body: JSON.stringify({ namespace, vectors }),
  })

  if (!res.ok) {
    const detail = await res.text()
    throw new Error(`Pinecone upsert failed (${res.status}): ${detail}`)
  }

  console.log(`Upserted ${records.length} vectors into Pinecone namespace "${namespace}".`)
  return true
}

async function main() {
  loadEnvFile(resolve(ROOT, '.env.local'))
  loadEnvFile(resolve(ROOT, '.env'))

  const force = process.argv.includes('--force')

  // Step 1: Extract & chunk fresh knowledge from portfolio + resume PDF + knowledge/
  execFileSync(process.execPath, [resolve(ROOT, 'scripts/extract-knowledge.mjs')], {
    stdio: 'inherit',
  })

  const config = resolveProviderConfig()
  if (!config) {
    console.error('Error: Set GEMINI_API_KEY or OPENAI_API_KEY in .env.local before running rag:ingest.')
    process.exit(1)
  }

  const knowledgePath = resolve(ROOT, 'data/portfolio-knowledge.json')
  const { chunks } = JSON.parse(readFileSync(knowledgePath, 'utf8'))
  const providerKey = `${config.provider}:${config.embeddingModel}`

  // Step 2: Reuse cached embeddings for unchanged chunks (saves API calls & cost)
  const indexPath = resolve(ROOT, 'api/_data/vector-index.json')
  const cachedByHash = new Map()
  if (!force && existsSync(indexPath)) {
    try {
      const existing = JSON.parse(readFileSync(indexPath, 'utf8'))
      if (existing.providerKey === providerKey && Array.isArray(existing.records)) {
        for (const rec of existing.records) {
          if (rec.contentHash && Array.isArray(rec.embedding)) {
            cachedByHash.set(rec.contentHash, rec.embedding)
          }
        }
      }
    } catch {
      // Rebuild cache cleanly
    }
  }

  const toEmbed = []
  const toEmbedIndices = []
  const embeddings = new Array(chunks.length)

  chunks.forEach((chunk, idx) => {
    const hit = cachedByHash.get(chunk.contentHash)
    if (hit) {
      embeddings[idx] = hit
    } else {
      toEmbed.push(chunk.content)
      toEmbedIndices.push(idx)
    }
  })

  if (toEmbed.length > 0) {
    console.log(`Generating embeddings for ${toEmbed.length} chunk(s) using ${providerKey}...`)
    const freshVectors = await embedBatch(toEmbed, config)
    toEmbedIndices.forEach((idx, j) => {
      embeddings[idx] = freshVectors[j]
    })
  } else {
    console.log(`All ${chunks.length} chunks matched cached embeddings (${providerKey}).`)
  }

  const records = chunks.map((chunk, idx) => ({
    ...chunk,
    embedding: embeddings[idx],
  }))

  mkdirSync(resolve(ROOT, 'api/_data'), { recursive: true })
  writeFileSync(
    indexPath,
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      providerKey,
      dimensions: 768,
      recordCount: records.length,
      records,
    }),
  )
  console.log(`Saved precomputed vector index to api/_data/vector-index.json`)

  // Step 3: Upsert to configured Vector DB (Supabase pgvector and/or Pinecone)
  const usedSupabase = await upsertSupabase(records)
  const usedPinecone = await upsertPinecone(records)

  if (!usedSupabase && !usedPinecone) {
    console.log('No Supabase or Pinecone credentials set — using precomputed local vector index (api/_data/vector-index.json).')
  }
}

main().catch((err) => {
  console.error('RAG ingestion failed:', err)
  process.exit(1)
})

