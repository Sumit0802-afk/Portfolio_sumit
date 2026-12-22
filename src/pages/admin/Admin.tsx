import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SiteContent } from '../../content/types.ts'
import { validateSiteContent } from '../../../api/_lib/contentSchema.ts'
import { api, ApiError, fileToBase64, timeAgo, TOKEN_KEY } from './api.ts'
import { CONTENT_TABS, MediaContext, type Edit, type Uploader } from './editors.tsx'
import { inputCls } from './fields.tsx'
import Dashboard from './Dashboard.tsx'
import Messages from './Messages.tsx'
import Media from './Media.tsx'
import Activity from './Activity.tsx'
import { Badge, ConfirmProvider, ErrorBox, Modal, Spinner, ToastProvider, useConfirm, useToast } from './ui.tsx'

interface LoadResponse {
  content: SiteContent
  sha: string
  repo: string
  branch: string
  tokenSource: string
  db: boolean
  draft: { content: SiteContent; baseSha: string; updatedAt: string } | { error: string } | null
}

type DraftState = { content: SiteContent; baseSha: string; updatedAt: string } | null

// ---------------------------------------------------------------- login

function Login({ onToken }: { onToken: (t: string) => void }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <form
        className="w-full max-w-[360px] rounded-[18px] border border-border bg-bg-raised p-7 flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setErr('')
          try {
            const { token } = await api<{ token: string }>('login', null, { password })
            onToken(token)
          } catch (ex) {
            setErr((ex as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <h1 className="font-serif text-2xl text-white">Admin login</h1>
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          placeholder="Password"
          aria-label="Password"
          className={`${inputCls} !py-2.5`}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {err && <p className="text-[13px] text-red-400">{err}</p>}
        <button className="btn btn-primary justify-center" disabled={busy || !password}>
          {busy ? (
            <>
              <Spinner /> Checking…
            </>
          ) : (
            'Login'
          )}
        </button>
        <Link to="/" className="text-center text-[12.5px] text-muted hover:text-ink">
          ← Back to site
        </Link>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------- preview

const PREVIEW_PATHS = [
  { path: '/', label: 'Home' },
  { path: '/work', label: 'Work' },
  { path: '/about', label: 'About' },
  { path: '/infra', label: 'Tech stack' },
  { path: '/resume', label: 'Resume' },
  { path: '/contact', label: 'Contact' },
  { path: '/notes', label: 'Notes' },
]

function Preview({ open, onClose, content }: { open: boolean; onClose: () => void; content: SiteContent }) {
  const [path, setPath] = useState('/')
  const [width, setWidth] = useState<'100%' | '390px'>('100%')
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!open) return
    ;(window as unknown as { __ADMIN_PREVIEW_CONTENT__?: SiteContent }).__ADMIN_PREVIEW_CONTENT__ = content
    setNonce((n) => n + 1)
  }, [open, content])
  return (
    <Modal open={open} onClose={onClose} title="Preview (unpublished changes)" wide>
      <div className="h-full flex flex-col">
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-border">
          {PREVIEW_PATHS.map((p) => (
            <button key={p.path} onClick={() => setPath(p.path)} className={`filter-pill !py-1 ${path === p.path ? '!text-black !bg-accent !border-accent' : ''}`}>
              {p.label}
            </button>
          ))}
          <div className="ml-auto flex gap-1.5">
            <button onClick={() => setWidth('100%')} className={`filter-pill !py-1 ${width === '100%' ? '!text-black !bg-accent !border-accent' : ''}`}>
              Desktop
            </button>
            <button onClick={() => setWidth('390px')} className={`filter-pill !py-1 ${width === '390px' ? '!text-black !bg-accent !border-accent' : ''}`}>
              Mobile
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 bg-black flex justify-center rounded-b-[18px] overflow-hidden">
          {open && <iframe key={`${path}-${nonce}`} title="Site preview" src={`${path}?__preview=1`} style={{ width }} className="h-full border-0 bg-bg" />}
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- shell

const SPECIAL_TABS = [
  { id: 'dashboard', label: 'Dashboard', group: 'Overview' },
  { id: 'messages', label: 'Messages', group: 'Overview' },
  { id: 'media', label: 'Media library', group: 'Site' },
  { id: 'activity', label: 'Activity log', group: 'Site' },
] as const

const GROUPS = ['Overview', 'Content', 'Site'] as const

function Editor({ token, onLogout }: { token: string; onLogout: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [content, setContent] = useState<SiteContent | null>(null)
  const [published, setPublished] = useState('')
  const [sha, setSha] = useState('')
  const [meta, setMeta] = useState({ repo: '', branch: '', tokenSource: '', db: false })
  const [draft, setDraft] = useState<DraftState>(null)
  const [draftError, setDraftError] = useState('')
  const [draftOffer, setDraftOffer] = useState<DraftState>(null)
  const [savedDraftJson, setSavedDraftJson] = useState('')
  const [loadErr, setLoadErr] = useState('')
  const [tab, setTab] = useState('dashboard')
  const [navOpen, setNavOpen] = useState(false)
  const [busy, setBusy] = useState<'' | 'draft' | 'publish'>('')
  const [message, setMessage] = useState('')
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const [previewOpen, setPreviewOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [lastPublish, setLastPublish] = useState<{ at: string; url: string } | null>(null)

  const handleErr = useCallback(
    (ex: unknown) => {
      if (ex instanceof ApiError && ex.status === 401) {
        toast('error', 'Your session expired. Please log in again.')
        onLogout()
      }
      return (ex as Error).message
    },
    [onLogout, toast],
  )

  const load = useCallback(async () => {
    setLoadErr('')
    try {
      const data = await api<LoadResponse>('load', token)
      setContent(data.content)
      setPublished(JSON.stringify(data.content))
      setSha(data.sha)
      setMeta({ repo: data.repo, branch: data.branch, tokenSource: data.tokenSource, db: data.db })
      if (data.draft && 'error' in data.draft) {
        setDraftError(data.draft.error)
        setDraft(null)
      } else {
        const d = data.draft as DraftState
        setDraftError('')
        setDraft(d)
        setSavedDraftJson(d ? JSON.stringify(d.content) : '')
        if (d && JSON.stringify(d.content) !== JSON.stringify(data.content)) setDraftOffer(d)
      }
    } catch (ex) {
      setLoadErr(handleErr(ex))
    }
  }, [token, handleErr])

  useEffect(() => {
    load()
  }, [load])

  const current = useMemo(() => (content ? JSON.stringify(content) : ''), [content])
  const dirty = !!content && current !== published
  const unsavedDraft = dirty && current !== savedDraftJson

  useEffect(() => {
    if (!unsavedDraft) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsavedDraft])

  const edit: Edit = useCallback((fn) => {
    setContent((c) => {
      if (!c) return c
      const d = structuredClone(c)
      fn(d)
      return d
    })
  }, [])

  const upload: Uploader = useCallback(
    async (file, kind) => {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
      if (kind === 'pdf' && !isPdf) throw new Error('Please choose a PDF file.')
      if (kind === 'image' && !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Please choose a PNG, JPG, WEBP or GIF image.')
      if (file.size > 3_000_000) throw new Error(`File is ${(file.size / 1e6).toFixed(1)} MB. The limit is 3 MB; compress it and try again.`)
      try {
        const dataBase64 = await fileToBase64(file)
        const { url } = await api<{ url: string }>('upload', token, { name: file.name, dataBase64 })
        setPreviews((p) => ({ ...p, [url]: URL.createObjectURL(file) }))
        toast('success', `${file.name} uploaded. Publish to use it on the site.`)
        return url
      } catch (ex) {
        throw new Error(handleErr(ex))
      }
    },
    [token, handleErr, toast],
  )

  const problem = useMemo(() => (content ? validateSiteContent(content) : null), [content])

  async function saveDraft() {
    if (!content) return
    if (problem) return toast('error', `Fix this first: ${problem}`)
    setBusy('draft')
    try {
      const { updatedAt } = await api<{ updatedAt: string }>('draft.save', token, { content, baseSha: sha })
      setDraft({ content, baseSha: sha, updatedAt })
      setSavedDraftJson(current)
      toast('success', 'Draft saved. It is not live until you publish.')
    } catch (ex) {
      toast('error', handleErr(ex))
    } finally {
      setBusy('')
    }
  }

  async function publish() {
    if (!content) return
    if (problem) return toast('error', `Fix this first: ${problem}`)
    setBusy('publish')
    try {
      const out = await api<{ sha: string; commitUrl: string }>('save', token, { content, sha, message })
      setSha(out.sha)
      setPublished(current)
      setDraft(null)
      setSavedDraftJson('')
      setMessage('')
      setPublishOpen(false)
      setLastPublish({ at: new Date().toISOString(), url: out.commitUrl })
      toast('success', 'Published. Vercel is rebuilding the site; it updates in about 1–2 minutes.', { href: out.commitUrl, label: 'View commit ↗' })
    } catch (ex) {
      toast('error', handleErr(ex))
    } finally {
      setBusy('')
    }
  }

  async function discardChanges() {
    if (!(await confirm({ title: 'Discard changes?', text: 'Revert the editor to the published version. A saved draft is kept unless you delete it.', confirmLabel: 'Discard', danger: true })))
      return
    setContent(JSON.parse(published))
  }

  async function deleteDraft() {
    if (!(await confirm({ title: 'Delete draft?', text: 'Delete the saved draft from the database. The published site is not affected.', confirmLabel: 'Delete draft', danger: true })))
      return
    try {
      await api('draft.discard', token, {})
      setDraft(null)
      setSavedDraftJson('')
      setDraftOffer(null)
      toast('success', 'Draft deleted.')
    } catch (ex) {
      toast('error', handleErr(ex))
    }
  }

  if (!content) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center">
        {loadErr ? (
          <div className="max-w-[560px] flex flex-col gap-3">
            <ErrorBox text={loadErr} onRetry={load} />
            <button className="text-[13px] text-muted hover:text-ink" onClick={onLogout}>
              Logout
            </button>
          </div>
        ) : (
          <p className="text-muted flex items-center gap-2">
            <Spinner /> Loading content…
          </p>
        )}
      </div>
    )
  }

  const rawBase = meta.repo ? `https://raw.githubusercontent.com/${meta.repo}/${meta.branch}` : ''
  const allTabs = [...SPECIAL_TABS.map((t) => ({ ...t })), ...CONTENT_TABS.map((t) => ({ id: t.id, label: t.label, group: t.group }))]
  const active = allTabs.find((t) => t.id === tab) ?? allTabs[0]
  const contentTab = CONTENT_TABS.find((t) => t.id === active.id)
  const status = dirty ? (unsavedDraft ? 'Unsaved changes' : 'Draft saved') : 'Published'
  const go = (id: string) => {
    setTab(id)
    setNavOpen(false)
    window.scrollTo({ top: 0 })
  }

  const nav = (
    <nav className="flex flex-col gap-4" aria-label="Admin sections">
      {GROUPS.map((g) => (
        <div key={g} className="flex flex-col gap-0.5">
          <span className="px-3 pb-1 text-[10.5px] font-mono uppercase tracking-[0.12em] text-muted/70">{g}</span>
          {allTabs
            .filter((t) => t.group === g)
            .map((t) => (
              <button
                key={t.id}
                onClick={() => go(t.id)}
                aria-current={t.id === active.id ? 'page' : undefined}
                className={`text-left px-3 py-1.5 rounded-[9px] text-[13.5px] transition-colors border ${
                  t.id === active.id ? 'bg-accent/15 text-white border-accent/40' : 'text-muted hover:text-ink border-transparent'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>
      ))}
    </nav>
  )

  return (
    <MediaContext.Provider value={{ upload, previews, rawBase }}>
      <div className="min-h-screen">
        <header className="sticky top-0 z-30 border-b border-border bg-bg/90 backdrop-blur-md">
          <div className="max-w-[1400px] mx-auto px-4 py-2.5 flex flex-wrap items-center gap-2.5">
            <button className="md:hidden btn btn-outline !px-3 !py-1.5" onClick={() => setNavOpen(true)} aria-label="Open menu">
              ☰
            </button>
            <div className="mr-auto min-w-0">
              <h1 className="text-[15px] font-semibold text-white flex items-center gap-2">
                Site admin
                <Badge tone={dirty ? (unsavedDraft ? 'warn' : 'accent') : 'ok'}>{status}</Badge>
              </h1>
              <p className="text-[11px] text-muted font-mono truncate max-w-[60vw]" title={`token: ${meta.tokenSource}`}>
                {meta.repo} · {meta.branch}
              </p>
            </div>
            {dirty && (
              <button className="hidden sm:inline-flex text-[13px] text-muted hover:text-ink px-2" onClick={discardChanges}>
                Discard
              </button>
            )}
            <button className="btn btn-outline !py-2" onClick={() => setPreviewOpen(true)}>
              Preview
            </button>
            {meta.db && (
              <button className="btn btn-outline !py-2" disabled={!unsavedDraft || !!busy} onClick={saveDraft}>
                {busy === 'draft' ? (
                  <>
                    <Spinner /> Saving…
                  </>
                ) : (
                  'Save draft'
                )}
              </button>
            )}
            <button className="btn btn-primary !py-2" disabled={!dirty || !!busy} onClick={() => setPublishOpen(true)}>
              Publish
            </button>
            <a href="/" target="_blank" rel="noreferrer" className="hidden lg:inline-flex btn btn-outline !py-2">
              Site ↗
            </a>
            <button className="text-[13px] text-muted hover:text-ink px-1" onClick={onLogout}>
              Logout
            </button>
          </div>
          {problem && dirty && (
            <div className="border-t border-amber-500/30 bg-amber-500/10 text-amber-200 text-[12.5px] px-4 py-1.5 text-center">Can't publish yet: {problem}</div>
          )}
          {draftOffer && (
            <div className="border-t border-accent/30 bg-accent/10 text-[13px] text-ink px-4 py-2 flex flex-wrap items-center justify-center gap-3">
              <span>
                You have a draft saved {timeAgo(draftOffer.updatedAt)}
                {draftOffer.baseSha && draftOffer.baseSha !== sha ? ' (made on an older published version)' : ''}.
              </span>
              <button
                className="text-accent hover:underline"
                onClick={() => {
                  setContent(draftOffer.content)
                  setDraftOffer(null)
                }}
              >
                Open draft
              </button>
              <button className="text-muted hover:text-ink" onClick={() => setDraftOffer(null)}>
                Keep published
              </button>
              <button className="text-red-300 hover:underline" onClick={deleteDraft}>
                Delete draft
              </button>
            </div>
          )}
          {draftError && <div className="border-t border-red-500/30 bg-red-500/10 text-red-200 text-[12.5px] px-4 py-1.5 text-center">Drafts unavailable: {draftError}</div>}
        </header>

        {navOpen && (
          <div className="md:hidden fixed inset-0 z-40 bg-black/60" onClick={() => setNavOpen(false)}>
            <div className="absolute inset-y-0 left-0 w-[260px] bg-bg-raised border-r border-border p-4 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between items-center mb-4">
                <span className="text-white font-semibold text-[14px]">Menu</span>
                <button className="text-muted hover:text-ink" onClick={() => setNavOpen(false)} aria-label="Close menu">
                  ✕
                </button>
              </div>
              {nav}
            </div>
          </div>
        )}

        <div className="max-w-[1400px] mx-auto px-4 py-5 grid grid-cols-1 md:grid-cols-[210px_1fr] gap-6">
          <aside className="hidden md:block md:sticky md:top-[84px] md:self-start md:max-h-[calc(100vh-100px)] overflow-y-auto">{nav}</aside>
          <main className="flex flex-col gap-5 min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[20px] font-semibold text-white">{active.label}</h2>
              {lastPublish && tab === 'dashboard' && (
                <span className="text-[12.5px] text-muted">
                  Last published {timeAgo(lastPublish.at)} ·{' '}
                  <a className="text-accent hover:underline" href={lastPublish.url} target="_blank" rel="noreferrer">
                    commit
                  </a>
                </span>
              )}
            </div>
            {active.id === 'dashboard' && (
              <Dashboard token={token} content={content} dirty={dirty} draftInfo={draft ? `Saved ${timeAgo(draft.updatedAt)}` : ''} go={go} />
            )}
            {active.id === 'messages' && <Messages token={token} dbReady={meta.db} />}
            {active.id === 'media' && <Media token={token} content={content} upload={upload} rawBase={rawBase} />}
            {active.id === 'activity' && <Activity token={token} dbReady={meta.db} />}
            {contentTab && contentTab.render(content, edit)}
          </main>
        </div>

        <Preview open={previewOpen} onClose={() => setPreviewOpen(false)} content={content} />

        <Modal open={publishOpen} onClose={() => !busy && setPublishOpen(false)} title="Publish changes">
          <p className="text-[13.5px] text-muted mb-4 leading-relaxed">
            This commits your changes to GitHub. Vercel rebuilds the site and it goes live in about 1–2 minutes. You can undo by reverting the commit.
          </p>
          <label className="flex flex-col gap-1.5 text-[13px] text-muted mb-5">
            <span className="font-medium text-ink/90">What changed? (optional)</span>
            <input className={inputCls} placeholder="e.g. Added new project" value={message} maxLength={120} onChange={(e) => setMessage(e.target.value)} />
          </label>
          {problem && <p className="text-[13px] text-amber-300 mb-4">Can't publish yet: {problem}</p>}
          <div className="flex justify-end gap-2.5">
            <button className="btn btn-outline" disabled={!!busy} onClick={() => setPublishOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={!!busy || !!problem} onClick={publish}>
              {busy === 'publish' ? (
                <>
                  <Spinner /> Publishing…
                </>
              ) : (
                'Publish now'
              )}
            </button>
          </div>
        </Modal>
      </div>
    </MediaContext.Provider>
  )
}

export default function Admin() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(TOKEN_KEY))

  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    const prevTitle = document.title
    document.title = 'Admin'
    return () => {
      meta.remove()
      document.title = prevTitle
    }
  }, [])

  const logout = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY)
    setToken(null)
  }, [])

  return (
    <ToastProvider>
      <ConfirmProvider>
        {token ? (
          <Editor token={token} onLogout={logout} />
        ) : (
          <Login
            onToken={(t) => {
              sessionStorage.setItem(TOKEN_KEY, t)
              setToken(t)
            }}
          />
        )}
      </ConfirmProvider>
    </ToastProvider>
  )
}
