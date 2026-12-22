import type { DocumentInput } from './chunker.js'
import { PORTFOLIO_DOCUMENTS } from './knowledgeFallback.js'

// The whole portfolio is a few thousand words, so the model gets all of it with
// every question. Picking out a handful of matching pieces first is what made
// answers incomplete or "not found". If long notes ever push it past this size,
// api/chat.ts goes back to vector search.
const MAX_FULL_CONTEXT_CHARS = 200_000

const totalChars = PORTFOLIO_DOCUMENTS.reduce((sum, d) => sum + d.content.length, 0)

export const fitsInOnePrompt = totalChars > 0 && totalChars <= MAX_FULL_CONTEXT_CHARS

export function fullPortfolioText(): string {
  return PORTFOLIO_DOCUMENTS.map((d) => `## ${d.section}: ${d.title}\n${d.content}`).join('\n\n')
}

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9][a-z0-9.+#-]*[a-z0-9+#]/g) ?? [])

const indexed = PORTFOLIO_DOCUMENTS.map((doc) => ({ doc, words: words(`${doc.section} ${doc.title} ${doc.content}`) }))

// Words found in many documents ("sumit", "design") say little about which one
// an answer came from; rare ones ("satpal", "hedera") say a lot.
function weight(word: string): number {
  const found = indexed.filter((d) => d.words.has(word)).length
  return found === 0 ? 0 : Math.log(indexed.length / found)
}

/** The pages an answer drew on, for the link chips under it. */
export function sourcesFor(answer: string): Pick<DocumentInput, 'title' | 'section' | 'url'>[] {
  const terms = [...words(answer)].map((w) => ({ w, weight: weight(w) })).filter((t) => t.weight > 0)
  const scored = indexed
    .map(({ doc, words: has }) => ({ doc, score: terms.reduce((sum, t) => sum + (has.has(t.w) ? t.weight : 0), 0) }))
    .sort((a, b) => b.score - a.score)
  const best = scored[0]?.score ?? 0
  if (best < 4) return []

  const urls = new Set<string>()
  return scored
    .filter(({ doc, score }) => {
      if (doc.url === '/' || score < best * 0.6 || urls.has(doc.url)) return false
      urls.add(doc.url)
      return true
    })
    .slice(0, 3)
    .map(({ doc }) => ({ title: doc.title, section: doc.section, url: doc.url }))
}
