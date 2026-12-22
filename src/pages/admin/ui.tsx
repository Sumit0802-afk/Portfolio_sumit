import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

// ---------------------------------------------------------------- toasts

type ToastKind = 'success' | 'error' | 'info'
interface Toast {
  id: number
  kind: ToastKind
  text: string
  link?: { href: string; label: string }
}

const ToastCtx = createContext<(kind: ToastKind, text: string, link?: Toast['link']) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  const push = useCallback((kind: ToastKind, text: string, link?: Toast['link']) => {
    const id = nextId.current++
    setToasts((t) => [...t, { id, kind, text, link }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 9000 : 4500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed z-[100] bottom-4 right-4 left-4 sm:left-auto flex flex-col gap-2 sm:w-[380px]" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-[12px] border px-4 py-3 text-[13.5px] shadow-lg backdrop-blur-md flex items-start gap-3 ${
              t.kind === 'error'
                ? 'border-red-500/40 bg-red-950/80 text-red-100'
                : t.kind === 'success'
                  ? 'border-accent/40 bg-bg-raised/95 text-ink'
                  : 'border-border bg-bg-raised/95 text-ink'
            }`}
          >
            <span className="mt-px">{t.kind === 'error' ? '⚠' : t.kind === 'success' ? '✓' : 'ℹ'}</span>
            <span className="flex-1 break-words">
              {t.text}
              {t.link && (
                <>
                  {' '}
                  <a href={t.link.href} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                    {t.link.label}
                  </a>
                </>
              )}
            </span>
            <button className="text-muted hover:text-ink" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss">
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

// ---------------------------------------------------------------- modal + confirm

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  wide?: boolean
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${wide ? 'max-w-[1200px] h-[92vh]' : 'max-w-[440px]'} flex flex-col rounded-[18px] border border-border bg-bg-raised shadow-2xl`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-border">
          <h2 className="text-[15px] font-semibold text-white">{title}</h2>
          <button className="text-muted hover:text-ink text-lg leading-none" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className={`${wide ? 'flex-1 min-h-0' : 'p-5'}`}>{children}</div>
      </div>
    </div>
  )
}

interface ConfirmOptions {
  title: string
  text: string
  confirmLabel?: string
  danger?: boolean
}
const ConfirmCtx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false)
export const useConfirm = () => useContext(ConfirmCtx)

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  const ask = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), [])
  const close = (v: boolean) => {
    state?.resolve(v)
    setState(null)
  }
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      <Modal open={!!state} onClose={() => close(false)} title={state?.title ?? ''}>
        <p className="text-muted text-[14px] leading-relaxed mb-5">{state?.text}</p>
        <div className="flex justify-end gap-2.5">
          <button className="btn btn-outline" onClick={() => close(false)}>
            Cancel
          </button>
          <button
            autoFocus
            className={`btn ${state?.danger ? 'border-red-500/60 bg-red-500/15 text-red-200 hover:bg-red-500/25' : 'btn-primary'}`}
            onClick={() => close(true)}
          >
            {state?.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </Modal>
    </ConfirmCtx.Provider>
  )
}

// ---------------------------------------------------------------- bits

export function Spinner({ className = '' }: { className?: string }) {
  return <span className={`inline-block w-4 h-4 rounded-full border-2 border-accent/30 border-t-accent animate-spin ${className}`} aria-hidden="true" />
}

export function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <div className="rounded-[14px] border border-dashed border-border px-6 py-10 text-center">
      <p className="text-ink text-[14.5px] font-medium">{title}</p>
      {text && <p className="text-muted text-[13px] mt-1.5">{text}</p>}
    </div>
  )
}

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="rounded-[14px] border border-red-500/30 bg-red-500/[0.07] px-4 py-3 text-[13.5px] text-red-200 flex flex-wrap items-center gap-3">
      <span className="flex-1 min-w-[200px] break-words">{text}</span>
      {onRetry && (
        <button className="btn btn-outline !py-1.5" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  )
}

export function Badge({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'muted' | 'accent' | 'warn' | 'ok' }) {
  const tones = {
    muted: 'border-border text-muted',
    accent: 'border-accent/40 text-accent bg-accent/10',
    warn: 'border-amber-500/40 text-amber-300 bg-amber-500/10',
    ok: 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10',
  }
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] font-mono ${tones[tone]}`}>{children}</span>
}
