import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Check, Copy, RotateCcw, Send, Sparkles, X } from 'lucide-react'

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

export default function PortfolioChatbot() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const copyTimerRef = useRef<number | null>(null)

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
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  async function copyMessage(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1500)
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }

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
    const timeoutId = window.setTimeout(() => controller.abort(new Error('Request timed out')), 35000)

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
      let receivedContent = false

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
              if (payload.text.length > 0) receivedContent = true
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

      if (!receivedContent) {
        throw new Error('No response was generated. Please try again.')
      }
    } catch (err) {
      if (controller.signal.aborted) {
        const reason = controller.signal.reason
        if (reason instanceof Error && reason.message === 'Request timed out') {
          setErrorBanner('The AI took too long to respond. Please try again.')
          setLastFailedPrompt(trimmed)
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: m.content || 'Request timed out while waiting for a response. Please retry.',
                    isError: true,
                  }
                : m,
            ),
          )
        }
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
      window.clearTimeout(timeoutId)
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

  return (
    <div className="fixed bottom-5 right-5 sm:bottom-6 sm:right-6 z-[60] flex flex-col items-end">
      {/* Fixed Bottom-Right Chat Window */}
      <div
        role="dialog"
        aria-modal="false"
        aria-label="Sumit's AI Portfolio Assistant"
        aria-hidden={!open}
        className={`fixed sm:static inset-x-3 bottom-[88px] sm:mb-4 w-auto sm:w-[430px] md:w-[460px] h-[min(600px,calc(100dvh-118px))] flex flex-col rounded-[22px] border border-accent/30 bg-gradient-to-b from-[#091529]/95 via-[#060e1d]/95 to-[#03060c]/98 backdrop-blur-2xl shadow-[0_28px_90px_-16px_rgba(0,0,0,0.9),0_0_50px_-14px_rgba(77,163,255,0.35)] overflow-hidden origin-bottom-right transition-all duration-300 ease-cine ${
          open
            ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 scale-90 translate-y-4 pointer-events-none'
        }`}
      >
        {/* Top glowing edge & subtle ambient radial light */}
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/85 to-transparent pointer-events-none" />
        <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-accent/[0.09] blur-3xl" />

        {/* Header */}
        <div className="relative flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[#183056] bg-gradient-to-r from-[#0a172d]/90 to-[#071122]/90 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <ChatbotAvatar
                sizeClass="w-11 h-11"
                className="border border-accent/65 shadow-[0_0_18px_rgba(77,163,255,0.5)] transition-transform duration-300 ease-cine hover:scale-105"
              />
              <span
                aria-hidden="true"
                className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#38bdf8] border-2 border-[#081222] shadow-[0_0_8px_#4da3ff]"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-serif text-[16.5px] font-semibold text-white truncate">
                  Sumit&apos;s AI Assistant
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/[0.12] px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-accent shrink-0">
                  <Sparkles size={10} strokeWidth={1.8} aria-hidden="true" />
                  Live
                </span>
              </div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted truncate mt-0.5">
                RAG · Grounded in portfolio
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={clearChat}
              title="Reset conversation"
              aria-label="Clear chat"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#1a3157] bg-[#081222]/80 hover:border-accent/50 hover:bg-accent/[0.12] hover:text-white text-muted text-[11px] font-mono transition-all duration-200"
            >
              <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Reset</span>
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              className="inline-flex items-center justify-center w-8 h-8 rounded-xl border border-[#1a3157] bg-[#081222]/80 hover:border-accent/50 hover:bg-accent/[0.12] hover:text-white text-muted transition-all duration-200"
            >
              <X size={15} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Messages Scroll Area */}
        <div
          ref={scrollRef}
          className="relative flex-1 overflow-y-auto px-4 py-4 space-y-4 scroll-smooth"
        >
          {messages.map((msg) => {
            const isUser = msg.role === 'user'
            const isStreamingEmpty = !isUser && isLoading && msg.content.length === 0
            const showCopy = !isUser && !msg.isError && msg.id !== 'welcome' && msg.content.trim().length > 0 && !isLoading

            return (
              <div
                key={msg.id}
                className={`group/msg flex flex-col ${isUser ? 'items-end' : 'items-start'} ${
                  msg.id !== 'welcome' ? 'animate-fade-in-up' : ''
                }`}
              >
                <div className={`flex items-start gap-2.5 w-full ${isUser ? 'justify-end' : 'justify-start'}`}>
                  {!isUser && (
                    <ChatbotAvatar
                      sizeClass="w-[34px] h-[34px]"
                      className="mt-0.5 border border-accent/55 shadow-[0_0_14px_rgba(77,163,255,0.36)]"
                    />
                  )}
                  <div
                    className={`relative ${isUser ? 'max-w-[85%]' : 'max-w-[calc(100%-2.75rem)]'} rounded-2xl px-3.5 py-2.5 transition-colors ${
                      isUser
                        ? 'bg-gradient-to-br from-accent/25 via-accent/[0.18] to-accent-2/20 border border-accent/45 text-white rounded-br-sm shadow-[0_8px_24px_-8px_rgba(77,163,255,0.38)]'
                        : msg.isError
                          ? 'bg-red-500/10 border border-red-400/35 text-ink rounded-bl-sm'
                          : 'bg-gradient-to-br from-[#0b1830]/90 to-[#060d1c]/95 border border-[#1a3157] text-ink rounded-bl-sm shadow-[0_6px_22px_-10px_rgba(0,0,0,0.65)]'
                    }`}
                  >
                    {isStreamingEmpty ? (
                      <div className="flex items-center gap-1.5 py-1.5 px-1" aria-label="Thinking">
                        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce [animation-delay:-0.24s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce [animation-delay:-0.12s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce" />
                      </div>
                    ) : isUser ? (
                      <p className="text-[13.5px] leading-[1.52] whitespace-pre-wrap break-words">
                        {msg.content}
                      </p>
                    ) : (
                      <MessageContent content={msg.content} />
                    )}

                    {showCopy && (
                      <button
                        type="button"
                        onClick={() => void copyMessage(msg.id, msg.content)}
                        aria-label="Copy response"
                        title="Copy response"
                        className="mt-2 inline-flex items-center gap-1 font-mono text-[10px] text-muted/75 hover:text-accent transition-colors"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check size={11} strokeWidth={2} className="text-accent" />
                            <span className="text-accent">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy size={11} strokeWidth={1.7} />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Source References (hidden on error messages) */}
                {!isUser && !msg.isError && msg.sources && msg.sources.length > 0 && msg.content.length > 0 && (
                  <div className="mt-2 pl-[44px] flex flex-wrap items-center gap-1.5 max-w-full">
                    {msg.sources.map((src) =>
                      src.url.startsWith('/') ? (
                        <Link
                          key={`${src.section}-${src.title}`}
                          to={src.url}
                          onClick={() => {
                            if (window.innerWidth < 640) setOpen(false)
                          }}
                          className="inline-flex items-center gap-1.5 font-mono text-[10px] px-2.5 py-1 rounded-full border border-[#1b345c] bg-[#081224]/90 text-muted hover:text-white hover:border-accent/55 hover:bg-accent/[0.12] transition-all duration-200"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-accent shadow-[0_0_6px_#4da3ff]" aria-hidden="true" />
                          <span>{src.title}</span>
                        </Link>
                      ) : (
                        <a
                          key={`${src.section}-${src.title}`}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 font-mono text-[10px] px-2.5 py-1 rounded-full border border-[#1b345c] bg-[#081224]/90 text-muted hover:text-white hover:border-accent/55 hover:bg-accent/[0.12] transition-all duration-200"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-accent shadow-[0_0_6px_#4da3ff]" aria-hidden="true" />
                          <span>{src.title}</span>
                          <ArrowUpRight size={10} strokeWidth={1.75} aria-hidden="true" />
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
            <div className="pt-2 pl-[44px]">
              <p className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-accent/85 mb-2.5">
                <Sparkles size={11} strokeWidth={1.75} aria-hidden="true" />
                Try asking
              </p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="group/chip inline-flex items-center gap-1.5 text-left text-[12px] px-3 py-1.5 rounded-full border border-accent/30 bg-accent/[0.08] text-ink/95 hover:text-white hover:bg-accent/[0.2] hover:border-accent/65 hover:-translate-y-0.5 hover:shadow-[0_6px_18px_-6px_rgba(77,163,255,0.45)] transition-all duration-200"
                  >
                    <span>{q}</span>
                    <ArrowUpRight
                      size={12}
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="text-accent/75 group-hover/chip:text-white group-hover/chip:translate-x-0.5 group-hover/chip:-translate-y-0.5 transition-transform"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Error Banner with Retry */}
          {errorBanner && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-red-400/35 bg-red-500/10 text-xs text-red-200">
              <span className="leading-snug">{errorBanner}</span>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => void sendMessage(lastFailedPrompt)}
                  className="shrink-0 font-mono text-[11px] px-2.5 py-1 rounded-lg border border-red-300/35 hover:bg-red-400/20 text-white transition-colors"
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
          className="p-3 border-t border-[#183056] bg-[#050b16]/95 backdrop-blur-md"
        >
          <div className="flex items-end gap-2 rounded-2xl border border-[#1b345c] bg-[#081224] p-1.5 pl-3 focus-within:border-accent/65 focus-within:shadow-[0_0_24px_-8px_rgba(77,163,255,0.45)] transition-all duration-200">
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
              className="flex-1 resize-none bg-transparent py-2 text-[13.5px] text-ink placeholder:text-muted/65 focus:outline-none disabled:opacity-60 max-h-28"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              aria-label="Send message"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-gradient-to-br from-accent/35 to-accent-2/35 border border-accent/55 text-white hover:from-accent/55 hover:to-accent-2/55 hover:border-accent shadow-[0_0_18px_-4px_rgba(77,163,255,0.55)] disabled:opacity-35 disabled:cursor-not-allowed transition-all duration-200 shrink-0"
            >
              <Send size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>

      {/* Fixed Bottom-Right Circular Avatar Launcher with Hover Tooltip & Ambient Glow */}
      <div className="group/launcher relative flex items-center">
        {!open && (
          <span
            aria-hidden="true"
            className="hidden sm:inline-flex items-center gap-1.5 mr-3 px-3.5 py-1.5 rounded-full border border-accent/35 bg-[#071122]/90 backdrop-blur-md font-mono text-[11px] uppercase tracking-[0.12em] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.6),0_0_18px_rgba(77,163,255,0.28)] opacity-0 translate-x-2 pointer-events-none transition-all duration-300 ease-cine group-hover/launcher:opacity-100 group-hover/launcher:translate-x-0"
          >
            <Sparkles size={12} strokeWidth={1.8} className="text-accent" />
            Ask Sumit&apos;s AI
          </span>
        )}
        <div className="relative">
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-2 rounded-full bg-accent/25 blur-md transition-opacity duration-300 motion-reduce:animate-none ${
              open ? 'opacity-0' : 'opacity-100 animate-pulse'
            }`}
          />
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={open ? "Close Sumit's AI assistant" : "Open Sumit's AI assistant"}
            className="group relative w-[60px] h-[60px] sm:w-[74px] sm:h-[74px] rounded-full p-0 overflow-hidden [clip-path:circle(50%_at_50%_50%)] border border-accent/70 hover:border-accent bg-[#03060c] shadow-[0_10px_30px_rgba(0,0,0,0.72),0_0_28px_rgba(77,163,255,0.58)] hover:shadow-[0_12px_40px_rgba(0,0,0,0.85),0_0_42px_rgba(77,163,255,0.85)] hover:scale-110 active:scale-95 transition-all duration-300 ease-cine focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <ChatbotAvatar
              sizeClass="w-full h-full"
              className="transition-transform duration-300 ease-cine group-hover:scale-105"
            />
            <span
              aria-hidden="true"
              className={`absolute inset-0 rounded-full flex items-center justify-center bg-[#03060c]/75 backdrop-blur-sm text-white transition-all duration-300 ease-cine ${
                open ? 'opacity-100 rotate-0 scale-100' : 'opacity-0 rotate-90 scale-75 pointer-events-none'
              }`}
            >
              <X size={24} strokeWidth={2.2} className="text-accent" />
            </span>
          </button>
          {!open && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-[#38bdf8] border-2 border-[#03060c] shadow-[0_0_10px_#4da3ff]"
            />
          )}
        </div>
      </div>
    </div>
  )
}

