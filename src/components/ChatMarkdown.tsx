import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'

const KNOWN_INTERNAL_ROUTE_RE = /^\/(?!\/)[^\s"'<>]*$/
const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/
const BARE_DOMAIN_RE =
  /^(?:www\.)?[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.(?:com|app|dev|io|org|in|ai|edu|co|net|me|xyz|info)(?:\/[^\s"'<>]*)?(?:\?[^\s"'<>]*)?(?:#[^\s"'<>]*)?$/i

export type SanitizedLink =
  | { kind: 'internal'; href: string }
  | { kind: 'mailto'; href: string }
  | { kind: 'external'; href: string }

/**
 * Validates and normalizes any link target before rendering an interactive link.
 * Rejects dangerous protocols such as javascript:, data:, vbscript:, and file:.
 */
export function sanitizeLinkUrl(rawUrl: string): SanitizedLink | null {
  if (!rawUrl) return null

  // Strip ASCII whitespace and control characters to prevent scheme obfuscation (e.g. "java\tscript:").
  const trimmed = rawUrl.trim().replace(/^<|>$/g, '')
  // eslint-disable-next-line no-control-regex
  const normalized = trimmed.replace(/[\u0000-\u001F\u007F]/g, '')
  if (!normalized) return null

  if (KNOWN_INTERNAL_ROUTE_RE.test(normalized) && !normalized.includes('\\')) {
    return { kind: 'internal', href: normalized }
  }

  if (EMAIL_RE.test(normalized)) {
    return { kind: 'mailto', href: `mailto:${normalized}` }
  }

  if (/^mailto:/i.test(normalized)) {
    const addr = normalized.slice(7).split('?')[0]?.trim()
    if (!addr || !EMAIL_RE.test(addr)) return null
    try {
      const parsed = new URL(normalized)
      if (parsed.protocol !== 'mailto:') return null
      return { kind: 'mailto', href: parsed.href }
    } catch {
      return null
    }
  }

  // Upgrade bare www. or known web hostnames (e.g. github.com/..., nexorahome.vercel.app) to https://
  let candidate = normalized
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    if (/^www\./i.test(candidate) || BARE_DOMAIN_RE.test(candidate)) {
      candidate = `https://${candidate}`
    } else {
      return null
    }
  }

  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null
    }
    return { kind: 'external', href: parsed.href }
  } catch {
    return null
  }
}

/**
 * Splits trailing sentence punctuation from auto-detected URLs while keeping balanced parentheses intact.
 */
function splitTrailingUrlPunctuation(rawToken: string): { cleanUrl: string; trailing: string } {
  let cleanUrl = rawToken
  let trailing = ''

  while (cleanUrl.length > 0) {
    const last = cleanUrl[cleanUrl.length - 1]
    if (/[.,;:!?'"`]/.test(last)) {
      trailing = last + trailing
      cleanUrl = cleanUrl.slice(0, -1)
      continue
    }
    if (last === ')' || last === ']') {
      const openChar = last === ')' ? '(' : '['
      let openCount = 0
      let closeCount = 0
      for (const ch of cleanUrl) {
        if (ch === openChar) openCount++
        else if (ch === last) closeCount++
      }
      if (closeCount > openCount) {
        trailing = last + trailing
        cleanUrl = cleanUrl.slice(0, -1)
        continue
      }
    }
    break
  }

  return { cleanUrl, trailing }
}

const LINK_CLASSES =
  'inline text-[#5bb0ff] visited:text-[#5bb0ff] font-medium hover:text-[#93ceff] hover:underline decoration-[#5bb0ff]/80 underline-offset-[3px] rounded-sm px-0.5 -mx-0.5 hover:bg-accent/[0.08] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent'

function renderInteractiveAnchor(
  sanitized: SanitizedLink,
  labelNode: React.ReactNode,
  key: string,
  extraClass = '',
  showExternalArrow = false,
  onNavigateInternal?: () => void,
): React.ReactNode {
  if (sanitized.kind === 'internal') {
    return (
      <Link key={key} to={sanitized.href} onClick={onNavigateInternal} className={`${LINK_CLASSES} ${extraClass}`}>
        {labelNode}
      </Link>
    )
  }

  if (sanitized.kind === 'mailto') {
    return (
      <a key={key} href={sanitized.href} className={`${LINK_CLASSES} break-all ${extraClass}`}>
        {labelNode}
      </a>
    )
  }

  return (
    <a
      key={key}
      href={sanitized.href}
      target="_blank"
      rel="noopener noreferrer"
      className={`${LINK_CLASSES} ${extraClass}`}
    >
      {labelNode}
      {showExternalArrow && (
        <ArrowUpRight size={11} strokeWidth={2} className="inline-block ml-0.5 -mt-0.5 shrink-0 opacity-80" aria-hidden="true" />
      )}
    </a>
  )
}

function renderBasicInline(text: string, keyPrefix: string): React.ReactNode[] {
  const inlineRe = /(\*\*[^*]+\*\*|`[^`]+`|\*(?!\s)[^*\n]+?(?<!\s)\*)/g
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = inlineRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    const key = `${keyPrefix}-${match.index}`
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key}
          className="font-mono text-[0.84em] bg-white/[0.08] text-accent px-1.5 py-0.5 rounded border border-accent/20"
        >
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key} className="italic text-ink/95">
          {token.slice(1, -1)}
        </em>,
      )
    }
    lastIndex = match.index + token.length
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }
  return parts
}

/**
 * Parses **bold**, *italic*, `code`, [label](url), mailto:, https://, http://, www., and bare web domains safely.
 */
export function renderInlineMarkdown(text: string, onNavigateInternal?: () => void): React.ReactNode[] {
  const tokenRegex =
    /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+(?:\([^)\s]*\)[^)\s]*)*\)|(?:https?:\/\/|www\.)[^\s<>]+|mailto:[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|(?<![@/\w.-])(?:[a-zA-Z0-9-]+\.)+(?:com|app|dev|io|org|in|ai|edu|co|net)(?:\/[^\s<>]*)?)/gi

  const nodes: React.ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(...renderBasicInline(text.slice(lastIndex, match.index), `t-${lastIndex}`))
    }
    const token = match[0]
    const key = `${match.index}-${token.slice(0, 12)}`

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {renderInlineMarkdown(token.slice(2, -2), onNavigateInternal)}
        </strong>,
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="font-mono text-[0.84em] bg-white/[0.08] text-accent px-1.5 py-0.5 rounded border border-accent/20"
        >
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('[')) {
      const mdMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      if (mdMatch) {
        const [, label, rawHref] = mdMatch
        const sanitized = sanitizeLinkUrl(rawHref)
        const labelNodes = renderBasicInline(label, `lbl-${match.index}`)
        if (sanitized) {
          nodes.push(
            renderInteractiveAnchor(
              sanitized,
              labelNodes.length === 1 ? labelNodes[0] : <>{labelNodes}</>,
              key,
              '',
              sanitized.kind === 'external',
              onNavigateInternal,
            ),
          )
        } else {
          // Unsafe protocol (e.g. javascript:) -> render harmlessly as plain text
          nodes.push(<span key={key}>{labelNodes}</span>)
        }
      } else {
        nodes.push(token)
      }
    } else {
      const { cleanUrl, trailing } = splitTrailingUrlPunctuation(token)
      const sanitized = sanitizeLinkUrl(cleanUrl)
      if (sanitized) {
        nodes.push(
          renderInteractiveAnchor(
            sanitized,
            cleanUrl,
            key,
            'break-all',
            sanitized.kind === 'external',
            onNavigateInternal,
          ),
        )
        if (trailing) nodes.push(trailing)
      } else {
        nodes.push(token)
      }
    }

    lastIndex = match.index + token.length
  }

  if (lastIndex < text.length) {
    nodes.push(...renderBasicInline(text.slice(lastIndex), `tail-${lastIndex}`))
  }

  return nodes
}

interface ListEntry {
  text: string
  indent: boolean
}

export const ChatMarkdown = React.memo(function ChatMarkdown({
  content,
  onNavigateInternal,
}: {
  content: string
  onNavigateInternal?: () => void
}) {
  const lines = content.split(/\r?\n/)
  const blocks: React.ReactNode[] = []
  let listType: 'ul' | 'ol' | null = null
  let listItems: ListEntry[] = []

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0 || !listType) return
    if (listType === 'ol') {
      blocks.push(
        <ol key={`ol-${keyPrefix}`} className="my-1.5 space-y-1.5 pl-5 list-decimal marker:text-accent marker:font-mono marker:text-[12px]">
          {listItems.map((item, idx) => (
            <li key={idx} className={`leading-[1.55] ${item.indent ? 'ml-3' : ''}`}>
              {renderInlineMarkdown(item.text, onNavigateInternal)}
            </li>
          ))}
        </ol>,
      )
    } else {
      blocks.push(
        <ul key={`ul-${keyPrefix}`} className="my-1.5 space-y-1.5 pl-4">
          {listItems.map((item, idx) => (
            <li
              key={idx}
              className={`relative leading-[1.55] pl-1.5 before:content-['•'] before:absolute before:-left-3 before:text-accent ${
                item.indent ? 'ml-3.5 text-[13px] before:content-["◦"] before:text-accent/75' : ''
              }`}
            >
              {renderInlineMarkdown(item.text, onNavigateInternal)}
            </li>
          ))}
        </ul>,
      )
    }
    listItems = []
    listType = null
  }

  lines.forEach((rawLine, idx) => {
    const leadingSpaces = rawLine.match(/^\s*/)?.[0].length ?? 0
    const trimmed = rawLine.trim()

    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/)
    if (bulletMatch) {
      if (listType === 'ol') flushList(`ol-${idx}`)
      listType = 'ul'
      listItems.push({ text: bulletMatch[1], indent: leadingSpaces >= 2 })
      return
    }

    const orderedMatch = trimmed.match(/^\d+\.\s+(.*)$/)
    if (orderedMatch) {
      if (listType === 'ul') flushList(`ul-${idx}`)
      listType = 'ol'
      listItems.push({ text: orderedMatch[1], indent: leadingSpaces >= 2 })
      return
    }

    flushList(String(idx))

    if (!trimmed) {
      blocks.push(<div key={`sp-${idx}`} className="h-1.5" />)
      return
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)$/)
    if (headingMatch) {
      blocks.push(
        <h3 key={`h-${idx}`} className="font-semibold text-white text-[14px] pt-1 leading-[1.4]">
          {renderInlineMarkdown(headingMatch[2], onNavigateInternal)}
        </h3>,
      )
      return
    }

    blocks.push(
      <p key={`p-${idx}`} className="leading-[1.58]">
        {renderInlineMarkdown(trimmed, onNavigateInternal)}
      </p>,
    )
  })
  flushList('end')

  return <div className="space-y-1 text-[13.5px] text-ink/95 break-words [overflow-wrap:anywhere]">{blocks}</div>
})
