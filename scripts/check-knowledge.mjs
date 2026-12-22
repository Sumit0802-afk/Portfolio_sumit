// Fails if any visitor-facing text in site.json is missing from what the
// chatbot is given, so new content can't silently become unanswerable.
import { readFileSync } from 'node:fs'
import { PORTFOLIO_DOCUMENTS } from '../api/_lib/knowledgeFallback.ts'

const site = JSON.parse(readFileSync('src/content/site.json', 'utf8'))
const known = PORTFOLIO_DOCUMENTS.map((d) => `${d.title}\n${d.content}`).join('\n')

// Not information about Sumit: images, icons, file names, button and heading
// labels, menu settings, and the chatbot's own greeting.
const IGNORED =
  /^(sections|chatbot)\b|\.(icon|image|portrait|ogImage|logoLetter|greeting|downloadName|slug|status)$|[eE]yebrow$|[bB]utton$|^home\.(\w+Title\w*)$|^contact\.(formTitle|otherText)$|^about\.interestsTitle$|^notes\.\d+\.slug$/

const missing = []
let checked = 0
;(function walk(value, path) {
  if (typeof value === 'string') {
    if (!value || IGNORED.test(path)) return
    checked++
    if (!known.includes(value)) missing.push(`${path}: ${value}`)
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) walk(child, path ? `${path}.${key}` : key)
  }
})(site, '')

if (missing.length) {
  console.error(`Chatbot is missing ${missing.length} of ${checked} texts:\n${missing.join('\n')}`)
  process.exit(1)
}
console.log(`Chatbot knows all ${checked} texts in site.json.`)
