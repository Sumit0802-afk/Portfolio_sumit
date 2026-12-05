import { createHash } from 'node:crypto'

export interface DocumentInput {
  id: string
  title: string
  section: string
  source: string
  url: string
  content: string
}

export interface KnowledgeChunk {
  id: string
  content: string
  contentHash: string
  metadata: {
    docId: string
    title: string
    section: string
    source: string
    url: string
    chunkIndex: number
    totalChunks: number
  }
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

function splitLongLine(line: string, maxChars: number): string[] {
  if (line.length <= maxChars) return [line]

  // Split at sentence endings followed by whitespace so URLs (https://...) and
  // tech names (Next.js, Node.js, B.Tech) are never broken apart.
  const sentences = line.split(/(?<=[.!?])\s+/)
  const parts: string[] = []
  let acc = ''

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (acc) {
        parts.push(acc.trim())
        acc = ''
      }
      // Fallback: split oversized sentence at whitespace word boundaries
      const words = sentence.split(/\s+/)
      let wordAcc = ''
      for (const word of words) {
        if (wordAcc && wordAcc.length + word.length + 1 > maxChars) {
          parts.push(wordAcc)
          wordAcc = word
        } else {
          wordAcc = wordAcc ? `${wordAcc} ${word}` : word
        }
      }
      if (wordAcc) parts.push(wordAcc)
      continue
    }

    if (acc && acc.length + sentence.length + 1 > maxChars) {
      parts.push(acc.trim())
      acc = sentence
    } else {
      acc = acc ? `${acc} ${sentence}` : sentence
    }
  }

  if (acc.trim()) parts.push(acc.trim())
  return parts
}

/**
 * Splits a document into meaningful overlapping chunks along paragraph, line,
 * and sentence boundaries so semantic retrieval preserves full context.
 */
export function chunkDocument(
  doc: DocumentInput,
  options: { maxChars?: number; overlapChars?: number } = {},
): KnowledgeChunk[] {
  const maxChars = options.maxChars ?? 700
  const overlapChars = options.overlapChars ?? 120
  const normalized = doc.content.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

  if (!normalized) return []

  if (normalized.length <= maxChars) {
    const chunkText = `[${doc.section} — ${doc.title}]\n${normalized}`
    return [
      {
        id: `${doc.id}#0`,
        content: chunkText,
        contentHash: sha256(chunkText),
        metadata: {
          docId: doc.id,
          title: doc.title,
          section: doc.section,
          source: doc.source,
          url: doc.url,
          chunkIndex: 0,
          totalChunks: 1,
        },
      },
    ]
  }

  const units: string[] = []
  for (const para of normalized.split(/\n\n+/)) {
    const trimmed = para.trim()
    if (!trimmed) continue
    if (trimmed.length <= maxChars) {
      units.push(trimmed)
    } else {
      for (const line of trimmed.split(/\n/)) {
        const lineTrimmed = line.trim()
        if (!lineTrimmed) continue
        units.push(...splitLongLine(lineTrimmed, maxChars))
      }
    }
  }

  const rawChunks: string[] = []
  let current = ''

  for (const unit of units) {
    if (current && current.length + unit.length + 2 > maxChars) {
      rawChunks.push(current.trim())
      const tail = current.slice(-overlapChars).trim()
      const boundary = tail.indexOf('\n') >= 0 ? tail.indexOf('\n') : tail.indexOf(' ')
      const cleanOverlap = boundary > 0 ? tail.slice(boundary + 1).trim() : tail
      current = cleanOverlap ? `${cleanOverlap}\n${unit}` : unit
    } else {
      current = current ? `${current}\n${unit}` : unit
    }
  }
  if (current.trim()) rawChunks.push(current.trim())

  return rawChunks.map((body, idx) => {
    const chunkText = `[${doc.section} — ${doc.title}]\n${body}`
    return {
      id: `${doc.id}#${idx}`,
      content: chunkText,
      contentHash: sha256(chunkText),
      metadata: {
        docId: doc.id,
        title: doc.title,
        section: doc.section,
        source: doc.source,
        url: doc.url,
        chunkIndex: idx,
        totalChunks: rawChunks.length,
      },
    }
  })
}

export function chunkDocuments(
  docs: DocumentInput[],
  options?: { maxChars?: number; overlapChars?: number },
): KnowledgeChunk[] {
  return docs.flatMap((doc) => chunkDocument(doc, options))
}
