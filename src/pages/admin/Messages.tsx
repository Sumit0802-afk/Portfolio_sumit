import React, { useCallback, useEffect, useState } from 'react'
import { api, timeAgo } from './api.ts'
import { inputCls } from './fields.tsx'
import { Badge, Empty, ErrorBox, Spinner, useConfirm, useToast } from './ui.tsx'

interface Message {
  id: string
  created_at: string
  name: string
  email: string
  project_type: string
  message: string
  status: 'new' | 'read' | 'archived'
}

const FILTERS = [
  { id: '', label: 'All' },
  { id: 'new', label: 'New' },
  { id: 'read', label: 'Read' },
  { id: 'archived', label: 'Archived' },
]

export default function Messages({ token, dbReady }: { token: string; dbReady: boolean }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<{ messages: Message[]; total: number; pageSize: number } | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q)
      setPage(1)
    }, 350)
    return () => clearTimeout(t)
  }, [q])

  const load = useCallback(async () => {
    if (!dbReady) return
    setLoading(true)
    setErr('')
    try {
      setData(await api('messages', token, undefined, { status, q: query, page, pageSize: 15 }))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [token, status, query, page, dbReady])

  useEffect(() => {
    load()
  }, [load])

  async function setMsgStatus(m: Message, next: Message['status']) {
    setBusy(m.id)
    try {
      await api('messages.update', token, { id: m.id, status: next })
      setData((d) => d && { ...d, messages: d.messages.map((x) => (x.id === m.id ? { ...x, status: next } : x)) })
      if (next !== 'read') toast('success', next === 'archived' ? 'Message archived.' : 'Marked as unread.')
    } catch (e) {
      toast('error', (e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function remove(m: Message) {
    if (!(await confirm({ title: 'Delete message?', text: `Delete the message from ${m.name}? This can't be undone.`, confirmLabel: 'Delete', danger: true })))
      return
    setBusy(m.id)
    try {
      await api('messages.delete', token, { id: m.id })
      toast('success', 'Message deleted.')
      await load()
    } catch (e) {
      toast('error', (e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!dbReady) {
    return (
      <Empty
        title="Inbox needs the database"
        text="Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel and run supabase/admin.sql. New contact form messages will then appear here."
      />
    )
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <div className="flex gap-1.5 overflow-x-auto">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => {
                setStatus(f.id)
                setPage(1)
              }}
              className={`filter-pill ${status === f.id ? '!text-black !bg-accent !border-accent' : ''}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <input className={`${inputCls} sm:max-w-[300px] sm:ml-auto`} placeholder="Search name, email or text…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {err && <ErrorBox text={err} onRetry={load} />}
      {loading && !data && <Spinner />}
      {data && data.messages.length === 0 && (
        <Empty title={query || status ? 'No messages match' : 'No messages yet'} text={query || status ? 'Try another filter or search.' : 'Contact form submissions will appear here.'} />
      )}

      <ul className={`flex flex-col gap-2.5 ${loading ? 'opacity-60' : ''}`}>
        {data?.messages.map((m) => (
          <li key={m.id} className={`rounded-[14px] border bg-bg-raised ${m.status === 'new' ? 'border-accent/40' : 'border-border'}`}>
            <button
              className="w-full text-left px-4 py-3 flex items-start gap-3"
              aria-expanded={open === m.id}
              onClick={() => {
                const next = open === m.id ? null : m.id
                setOpen(next)
                if (next && m.status === 'new') setMsgStatus(m, 'read')
              }}
            >
              <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${m.status === 'new' ? 'bg-accent' : 'bg-transparent'}`} />
              <span className="flex-1 min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className={`text-[14.5px] ${m.status === 'new' ? 'text-white font-semibold' : 'text-ink'}`}>{m.name}</span>
                  <span className="text-[12.5px] text-muted truncate">{m.email}</span>
                  {m.project_type && <Badge>{m.project_type}</Badge>}
                  {m.status === 'archived' && <Badge tone="warn">Archived</Badge>}
                </span>
                <span className="block text-[13px] text-muted truncate mt-0.5">{m.message}</span>
              </span>
              <span className="text-[12px] text-muted shrink-0">{timeAgo(m.created_at)}</span>
            </button>
            {open === m.id && (
              <div className="border-t border-border px-4 py-4 flex flex-col gap-4">
                <p className="text-[14px] text-ink whitespace-pre-wrap break-words leading-relaxed">{m.message}</p>
                <p className="text-[12px] text-muted">{new Date(m.created_at).toLocaleString()}</p>
                <div className="flex flex-wrap gap-2">
                  <a
                    className="btn btn-primary !py-1.5"
                    href={`mailto:${m.email}?subject=${encodeURIComponent('Re: your message on my portfolio')}`}
                  >
                    Reply by email
                  </a>
                  {m.status !== 'new' && (
                    <button className="btn btn-outline !py-1.5" disabled={busy === m.id} onClick={() => setMsgStatus(m, 'new')}>
                      Mark unread
                    </button>
                  )}
                  {m.status !== 'archived' ? (
                    <button className="btn btn-outline !py-1.5" disabled={busy === m.id} onClick={() => setMsgStatus(m, 'archived')}>
                      Archive
                    </button>
                  ) : (
                    <button className="btn btn-outline !py-1.5" disabled={busy === m.id} onClick={() => setMsgStatus(m, 'read')}>
                      Unarchive
                    </button>
                  )}
                  <button
                    className="btn border-red-500/50 text-red-300 hover:bg-red-500/10 !py-1.5"
                    disabled={busy === m.id}
                    onClick={() => remove(m)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      {data && data.total > data.pageSize && (
        <div className="flex items-center justify-between text-[13px] text-muted">
          <span>
            {data.total} messages · page {page} of {pages}
          </span>
          <div className="flex gap-2">
            <button className="btn btn-outline !py-1.5" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
              ← Prev
            </button>
            <button className="btn btn-outline !py-1.5" disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
