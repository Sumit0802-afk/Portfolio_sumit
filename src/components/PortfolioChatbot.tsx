import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

interface SourceRef {
  title: string
  section: string
  url: string
}

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources?: SourceRef[]
  isError?: boolean
}

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    "Hey! I'm Sumit's AI assistant. Ask me anything about Sumit's projects, technical skills, experience, or background!",
}

const SUGGESTED_QUESTIONS = [
  'Who is Sumit?',
  "Tell me about Sumit's projects.",
  'What technologies does Sumit work with?',
  'Does Sumit have any internship experience?',
  'How can I contact Sumit?',
  'Why should we hire Sumit?',
]

const AVATAR_SRC = '/assets/chatbot-avatar.webp'

function ChatbotAvatar({
  sizeClass,
  className = '',
}: {
  sizeClass: string
  className?: string
}) {
  return (
    <span
      className={`relative block ${sizeClass} rounded-full overflow-hidden [clip-path:circle(50%_at_50%_50%)] bg-[#03060c] shrink-0 ${className}`}
    >
      <img
        src={AVATAR_SRC}
        alt="Sumit Bhamu AI Assistant"
        loading="eager"
        decoding="async"
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.03] select-none pointer-events-none"
      />
    </span>
  )
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  // Parse **bold**, `code`, [label](url), and bare https:// URLs safely into React elements.
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s),]+)/g
  const nodes: React.ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    const key = `${match.index}-${token.slice(0, 12)}`

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={key} className="font-mono text-[0.85em] bg-white/[0.08] text-accent px-1 py-0.5 rounded border border-accent/20">
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('[')) {
      const mdMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      if (mdMatch) {
        const [, label, href] = mdMatch
        nodes.push(
          href.startsWith('/') ? (
            <Link key={key} to={href} className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
              {label}
            </Link>
          ) : (
            <a
              key={key}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
            >
              {label} ↗
            </a>
          ),
        )
      } else {
        nodes.push(token)
      }
    } else {
      nodes.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noreferrer"
          className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent break-all"
        >
          {token}
        </a>,
      )
    }
    lastIndex = match.index + token.length
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

function MessageContent({ content }: { content: string }) {
  const lines = content.split(/\r?\n/)
  const blocks: React.ReactNode[] = []
  let listItems: string[] = []

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return
    blocks.push(
      <ul key={`ul-${keyPrefix}`} className="my-1.5 space-y-1 pl-4">
        {listItems.map((item, idx) => (
          <li key={idx} className="relative pl-1.5 before:content-['•'] before:absolute before:-left-3 before:text-accent">
            {renderInlineFormatting(item)}
          </li>
        ))}
      </ul>,
    )
    listItems = []
  }

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim()
    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/)
    if (bulletMatch) {
      listItems.push(bulletMatch[1])
      return
    }
    flushList(String(idx))
    if (!trimmed) {
      blocks.push(<div key={`sp-${idx}`} className="h-1.5" />)
      return
    }
    blocks.push(
      <p key={`p-${idx}`} className="leading-[1.55]">
        {renderInlineFormatting(trimmed)}
      </p>,
    )
  })
  flushList('end')

  return <div className="space-y-1 text-[13.5px] text-ink/95 break-words">{blocks}</div>
}

interface WidgetPos {
  x: number
  y: number
}

function getLauncherMetrics(vw: number) {
  const isMobile = vw < 640
  return {
    btnSize: isMobile ? 54 : 64,
    margin: isMobile ? 16 : 24,
  }
}

function clampLauncherPos(x: number, y: number, vw: number, vh: number): WidgetPos {
  const { btnSize, margin } = getLauncherMetrics(vw)
  const maxX = Math.max(margin, vw - btnSize - margin)
  const maxY = Math.max(margin, vh - btnSize - margin)
  return {
    x: Math.min(Math.max(x, margin), maxX),
    y: Math.min(Math.max(y, margin), maxY),
  }
}

export default function PortfolioChatbot() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null)
  const [pos, setPos] = useState<WidgetPos | null>(null)
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  })
  const [isDragging, setIsDragging] = useState(false)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const suppressClickRef = useRef(false)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
  } | null>(null)

  useEffect(() => {
    const initViewport = () => {
      const vw = window.innerWidth
      const vh = window.innerHeight
      setViewport({ w: vw, h: vh })
      setPos((prev) => {
        if (!prev) {
          const { btnSize, margin } = getLauncherMetrics(vw)
          return { x: vw - btnSize - margin, y: vh - btnSize - margin }
        }
        return clampLauncherPos(prev.x, prev.y, vw, vh)
      })
    }

    initViewport()
    window.addEventListener('resize', initViewport)
    window.addEventListener('orientationchange', initViewport)
    return () => {
      window.removeEventListener('resize', initViewport)
      window.removeEventListener('orientationchange', initViewport)
    }
  }, [])

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isLoading, open])

  useEffect(() => {
    if (open) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 140)
      return () => window.clearTimeout(timer)
    }
  }, [open])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  function clearChat() {
    abortRef.current?.abort()
    setIsLoading(false)
    setErrorBanner(null)
    setLastFailedPrompt(null)
    setMessages([WELCOME_MESSAGE])
  }

  async function sendMessage(rawText: string) {
    const trimmed = rawText.trim()
    if (!trimmed || isLoading) return

    setErrorBanner(null)
    setLastFailedPrompt(null)
    setInput('')

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
    }
    const assistantId = `ai-${Date.now() + 1}`

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome' && !m.isError && m.content.trim())
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }))

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', content: '', sources: [] },
    ])
    setIsLoading(true)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          stream: true,
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        let errMessage = `Request failed (${res.status})`
        try {
          const errJson = (await res.json()) as { error?: string }
          if (errJson.error) errMessage = errJson.error
        } catch {
          // Keep default error message
        }
        throw new Error(errMessage)
      }

      const contentType = res.headers.get('content-type') ?? ''

      // Handle non-streaming JSON fallback cleanly if returned
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as { reply?: string; sources?: SourceRef[] }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: data.reply || 'No response received.', sources: data.sources ?? [] }
              : m,
          ),
        )
        return
      }

      if (!res.body) {
        throw new Error('Response stream was unavailable.')
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let currentEvent = 'message'

      while (true) {
        const { value, done } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim()
            continue
          }
          if (!line.startsWith('data:')) {
            if (!line.trim()) currentEvent = 'message'
            continue
          }
          const rawData = line.slice(5).trim()
          if (!rawData) continue

          try {
            const payload = JSON.parse(rawData) as {
              text?: string
              sources?: SourceRef[]
              error?: string
            }

            if (currentEvent === 'sources' && Array.isArray(payload.sources)) {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, sources: payload.sources } : m)),
              )
            } else if (currentEvent === 'delta' && typeof payload.text === 'string') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: m.content + payload.text } : m,
                ),
              )
            } else if (currentEvent === 'error') {
              throw new Error(payload.error || 'Failed while streaming response.')
            }
          } catch (parseErr) {
            if (currentEvent === 'error' && parseErr instanceof Error) {
              throw parseErr
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return
      }
      const message = err instanceof Error ? err.message : 'Unable to reach AI assistant right now.'
      setErrorBanner(message)
      setLastFailedPrompt(trimmed)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: m.content || 'Sorry, I ran into an issue answering that. You can retry below or contact Sumit directly.',
                isError: true,
              }
            : m,
        ),
      )
    } finally {
      setIsLoading(false)
      abortRef.current = null
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    void sendMessage(input)
  }

  function onTextareaKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void sendMessage(input)
    }
  }

  const showSuggestions = messages.length === 1 && !isLoading

  function startDrag(e: React.PointerEvent<HTMLElement>, captureTarget: HTMLElement) {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    const vw = window.innerWidth
    const vh = window.innerHeight
    const { btnSize, margin } = getLauncherMetrics(vw)
    const current = pos ?? { x: vw - btnSize - margin, y: vh - btnSize - margin }

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: current.x,
      originY: current.y,
      moved: false,
    }
    setIsDragging(true)
    try {
      captureTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore if pointer capture is unsupported
    }
  }

  function moveDrag(e: React.PointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true
    }
    if (!drag.moved) return

    const vw = window.innerWidth
    const vh = window.innerHeight
    setPos(clampLauncherPos(drag.originX + dx, drag.originY + dy, vw, vh))
  }

  function endDrag(e: React.PointerEvent<HTMLElement>, captureTarget: HTMLElement) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null
    setIsDragging(false)
    if (drag.moved) {
      suppressClickRef.current = true
    }
    try {
      if (captureTarget.hasPointerCapture(e.pointerId)) {
        captureTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignore release errors
    }
  }

  function onLostPointerCapture(e: React.PointerEvent<HTMLElement>) {
    if (dragRef.current?.pointerId !== e.pointerId) return
    dragRef.current = null
    setIsDragging(false)
  }

  const { btnSize, margin } = getLauncherMetrics(viewport.w)
  const resolvedPos = pos ?? { x: viewport.w - btnSize - margin, y: viewport.h - btnSize - margin }
  const isMobile = viewport.w < 640
  const panelW = Math.max(0, Math.min(420, viewport.w - (isMobile ? 24 : 32)))
  const panelH = Math.max(0, Math.min(560, viewport.h - 24))
  const gap = 14

  const preferAbove = resolvedPos.y > viewport.h * 0.45 && resolvedPos.y - panelH - gap >= 12
  const rawPanelTop = preferAbove
    ? resolvedPos.y - panelH - gap
    : resolvedPos.y + btnSize + gap
  const panelTop = Math.min(Math.max(rawPanelTop, 12), Math.max(12, viewport.h - panelH - 12))

  const preferRightAlign = resolvedPos.x + btnSize / 2 > viewport.w / 2
  const rawPanelLeft = isMobile
    ? 12
    : preferRightAlign
      ? resolvedPos.x + btnSize - panelW
      : resolvedPos.x
  const panelLeft = Math.min(Math.max(rawPanelLeft, 12), Math.max(12, viewport.w - panelW - 12))
  const transformOrigin = `${preferAbove ? 'bottom' : 'top'} ${preferRightAlign ? 'right' : 'left'}`

  return (
    <>
      {/* Movable & Smart-Anchored Chat Window */}
      <div
        role="dialog"
        aria-modal="false"
        aria-label="Sumit's AI Portfolio Assistant"
        aria-hidden={!open}
        style={{
          left: `${panelLeft}px`,
          top: `${panelTop}px`,
          width: `${panelW}px`,
          height: `${panelH}px`,
          transformOrigin,
        }}
        className={`fixed z-[60] flex flex-col rounded-[20px] border border-accent/25 bg-bg-raised/95 backdrop-blur-xl shadow-[0_24px_80px_-16px_rgba(0,0,0,0.85),0_0_40px_-12px_rgba(77,163,255,0.28)] overflow-hidden ${
          isDragging ? '' : 'transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]'
        } ${
          open
            ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 scale-95 translate-y-3 pointer-events-none'
        }`}
      >
        {/* Top subtle accent line */}
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/75 to-transparent pointer-events-none" />

        {/* Header (also acts as a drag handle for moving the assistant) */}
        <div
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return
            startDrag(e, e.currentTarget)
          }}
          onPointerMove={moveDrag}
          onPointerUp={(e) => endDrag(e, e.currentTarget)}
          onPointerCancel={(e) => endDrag(e, e.currentTarget)}
          onLostPointerCapture={onLostPointerCapture}
          className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-border bg-bg/70 touch-none select-none cursor-grab active:cursor-grabbing"
        >
          <div className="flex items-center gap-3 min-w-0">
            <ChatbotAvatar
              sizeClass="w-10 h-10"
              className="border border-accent/55 shadow-[0_0_16px_rgba(77,163,255,0.45)]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-serif text-[16px] font-semibold text-white truncate">
                  Sumit&apos;s AI Assistant
                </h2>
                <span
                  className="w-1.5 h-1.5 rounded-full bg-accent shadow-[0_0_8px_#4da3ff] animate-pulse shrink-0"
                  aria-hidden="true"
                />
              </div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted truncate">
                RAG · Grounded in portfolio
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={clearChat}
              title="Clear conversation"
              aria-label="Clear chat"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-bg/60 hover:border-accent/40 hover:text-accent text-muted text-[11px] font-mono transition-colors"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-3.5 h-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 6h18" />
                <path d="M8 6V4h8v2" />
                <path d="M19 6l-1 14H6L5 6" />
              </svg>
              <span className="hidden sm:inline">Clear</span>
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-border bg-bg/60 hover:border-accent/40 hover:text-white text-muted transition-colors"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Messages Scroll Area */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-4 py-4 space-y-4 scroll-smooth"
        >
          {messages.map((msg) => {
            const isUser = msg.role === 'user'
            const isStreamingEmpty = !isUser && isLoading && msg.content.length === 0

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div className={`flex items-start gap-2.5 w-full ${isUser ? 'justify-end' : 'justify-start'}`}>
                  {!isUser && (
                    <ChatbotAvatar
                      sizeClass="w-8 h-8"
                      className="mt-0.5 border border-accent/50 shadow-[0_0_12px_rgba(77,163,255,0.34)]"
                    />
                  )}
                  <div
                    className={`${isUser ? 'max-w-[88%]' : 'max-w-[calc(100%-2.625rem)]'} rounded-2xl px-3.5 py-2.5 ${
                      isUser
                        ? 'bg-accent/[0.16] border border-accent/40 text-white rounded-br-sm shadow-[0_4px_20px_-6px_rgba(77,163,255,0.3)]'
                        : msg.isError
                          ? 'bg-red-500/10 border border-red-400/30 text-ink rounded-bl-sm'
                          : 'bg-bg/85 border border-border text-ink rounded-bl-sm'
                    }`}
                  >
                    {isStreamingEmpty ? (
                      <div className="flex items-center gap-1.5 py-1.5 px-1" aria-label="Thinking">
                        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce [animation-delay:-0.24s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce [animation-delay:-0.12s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce" />
                      </div>
                    ) : isUser ? (
                      <p className="text-[13.5px] leading-[1.5] whitespace-pre-wrap break-words">
                        {msg.content}
                      </p>
                    ) : (
                      <MessageContent content={msg.content} />
                    )}
                  </div>
                </div>

                {/* Source References */}
                {!isUser && msg.sources && msg.sources.length > 0 && msg.content.length > 0 && (
                  <div className="mt-1.5 pl-[42px] flex flex-wrap gap-1.5 max-w-full">
                    {msg.sources.map((src) =>
                      src.url.startsWith('/') ? (
                        <Link
                          key={`${src.section}-${src.title}`}
                          to={src.url}
                          onClick={() => {
                            if (window.innerWidth < 640) setOpen(false)
                          }}
                          className="inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-full border border-border bg-bg/70 text-muted hover:text-accent hover:border-accent/40 transition-colors"
                        >
                          <span className="w-1 h-1 rounded-full bg-accent/80" aria-hidden="true" />
                          {src.title}
                        </Link>
                      ) : (
                        <a
                          key={`${src.section}-${src.title}`}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-full border border-border bg-bg/70 text-muted hover:text-accent hover:border-accent/40 transition-colors"
                        >
                          <span className="w-1 h-1 rounded-full bg-accent/80" aria-hidden="true" />
                          {src.title} ↗
                        </a>
                      ),
                    )}
                  </div>
                )}
              </div>
            )
          })}

          {/* Suggested Questions for first-time visitors */}
          {showSuggestions && (
            <div className="pt-1">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted mb-2">
                Suggested questions
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="text-left text-[12px] px-3 py-1.5 rounded-full border border-accent/25 bg-accent/[0.06] text-ink/90 hover:text-white hover:bg-accent/[0.16] hover:border-accent/55 transition-all"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Error Banner with Retry */}
          {errorBanner && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-red-400/30 bg-red-500/10 text-xs text-red-200">
              <span className="leading-snug">{errorBanner}</span>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => void sendMessage(lastFailedPrompt)}
                  className="shrink-0 font-mono text-[11px] px-2 py-1 rounded border border-red-300/30 hover:bg-red-400/20 text-white transition-colors"
                >
                  Retry
                </button>
              )}
            </div>
          )}
        </div>

        {/* Input Form */}
        <form
          onSubmit={onSubmit}
          className="p-3 border-t border-border bg-bg/85 flex items-end gap-2"
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onTextareaKeyDown}
            placeholder="Ask about Sumit's projects, skills..."
            aria-label="Ask Sumit's AI assistant"
            maxLength={1000}
            disabled={isLoading}
            className="flex-1 resize-none bg-bg-raised border border-border rounded-xl px-3.5 py-2.5 text-[13.5px] text-ink placeholder:text-muted/70 focus:outline-none focus:border-accent/60 focus:shadow-[0_0_0_2px_rgba(77,163,255,0.14)] disabled:opacity-60 max-h-28"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            aria-label="Send message"
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-accent/20 border border-accent/45 text-accent hover:bg-accent/30 hover:text-white hover:border-accent/70 shadow-[0_0_18px_-4px_rgba(77,163,255,0.5)] disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0"
          >
            <svg
              viewBox="0 0 24 24"
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M22 2 11 13" />
              <path d="m22 2-7 20-4-9-9-4Z" />
            </svg>
          </button>
        </form>
      </div>

      {/* Movable Floating Circular Avatar Launcher Button */}
      <button
        type="button"
        onPointerDown={(e) => {
          suppressClickRef.current = false
          startDrag(e, e.currentTarget)
        }}
        onPointerMove={moveDrag}
        onPointerUp={(e) => endDrag(e, e.currentTarget)}
        onPointerCancel={(e) => endDrag(e, e.currentTarget)}
        onLostPointerCapture={onLostPointerCapture}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false
            return
          }
          setOpen((v) => !v)
        }}
        title="Drag to move · Click to chat"
        aria-expanded={open}
        aria-label={open ? "Close Sumit's AI assistant" : "Open Sumit's AI assistant"}
        style={{
          left: `${resolvedPos.x}px`,
          top: `${resolvedPos.y}px`,
        }}
        className={`group fixed z-[60] w-[54px] h-[54px] sm:w-[64px] sm:h-[64px] rounded-full p-0 overflow-hidden [clip-path:circle(50%_at_50%_50%)] border border-accent/60 hover:border-accent bg-[#03060c] shadow-[0_8px_28px_rgba(0,0,0,0.65),0_0_24px_rgba(77,163,255,0.52)] hover:shadow-[0_10px_34px_rgba(0,0,0,0.75),0_0_34px_rgba(77,163,255,0.78)] touch-none select-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
          isDragging ? 'scale-105 shadow-[0_12px_36px_rgba(0,0,0,0.8),0_0_36px_rgba(77,163,255,0.78)]' : 'hover:scale-105 active:scale-95 transition-all duration-300 ease-out'
        }`}
      >
        <ChatbotAvatar
          sizeClass="w-full h-full"
          className="transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
        <span
          aria-hidden="true"
          className={`absolute inset-0 rounded-full flex items-center justify-center bg-[#03060c]/75 backdrop-blur-sm text-white transition-opacity duration-200 ${
            open ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <svg
            viewBox="0 0 24 24"
            className="w-5 h-5 sm:w-6 sm:h-6 text-accent"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </span>
      </button>
    </>
  )
}

