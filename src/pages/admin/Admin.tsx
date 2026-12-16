import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { IconCard, Note, Project, SiteContent, TimelineEntry, Certification, SkillGroup } from '../../content/types.ts'
import { CARD_ICONS } from '../../content/icons.tsx'
import { techIcons } from '../../data/techIcons.ts'
import { Field, Grid, ObjectList, Section, Select, StringList, Tags, Text, Toggle } from './fields.tsx'

const TOKEN_KEY = 'portfolio-admin-token'

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function api<T>(action: string, token: string | null, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin?action=${action}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let data: Record<string, unknown> = {}
  try {
    data = await res.json()
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) throw new ApiError(res.status, (data.error as string) || `Request failed (${res.status})`)
  return data as T
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

// ---------------------------------------------------------------- uploads

type Uploader = (file: File) => Promise<string>
const UploadContext = React.createContext<{ upload: Uploader; previews: Record<string, string> }>({
  upload: async () => '',
  previews: {},
})

function FileField({
  label,
  value,
  onChange,
  accept,
  kind,
  hint,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  accept: string
  kind: 'image' | 'pdf'
  hint?: string
}) {
  const { upload, previews } = React.useContext(UploadContext)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const preview = previews[value] ?? value

  return (
    <Field label={label} hint={hint}>
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        {kind === 'image' && value && (
          <img src={preview} alt="" className="w-28 h-20 object-cover rounded-[8px] border border-border bg-bg shrink-0" />
        )}
        <div className="flex-1 flex flex-col gap-2">
          <input
            className="w-full rounded-[10px] border border-border bg-bg px-3 py-2 text-[13px] font-mono text-ink focus:border-accent/60 focus:outline-none"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <div className="flex items-center gap-3">
            <button type="button" className="btn btn-outline !py-1.5 !text-[12.5px]" disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? 'Uploading…' : kind === 'pdf' ? 'Upload new PDF' : 'Upload new image'}
            </button>
            {kind === 'pdf' && value && (
              <a href={preview} target="_blank" rel="noreferrer" className="text-[12.5px] text-accent hover:underline">
                View ↗
              </a>
            )}
          </div>
          {err && <span className="text-[12.5px] text-red-400">{err}</span>}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setErr('')
          setBusy(true)
          try {
            onChange(await upload(file))
          } catch (ex) {
            setErr((ex as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      />
    </Field>
  )
}

// ---------------------------------------------------------------- sections

const TIMELINE_ITEM = (): TimelineEntry => ({ period: '', title: '', place: '', detail: '' })

function TimelineEditor({ items, onChange, addLabel }: { items: TimelineEntry[]; onChange: (v: TimelineEntry[]) => void; addLabel: string }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={TIMELINE_ITEM}
      addLabel={addLabel}
      titleOf={(e) => [e.title, e.place].filter(Boolean).join(' — ')}
      render={(e, set) => (
        <>
          <Grid>
            <Text label="Title / role" value={e.title} onChange={(v) => set({ title: v })} />
            <Text label="Period" value={e.period} onChange={(v) => set({ period: v })} placeholder="Jan 2026 – Present" />
          </Grid>
          <Text label="Place" value={e.place} onChange={(v) => set({ place: v })} />
          <Text label="Detail" value={e.detail} onChange={(v) => set({ detail: v })} multiline />
        </>
      )}
    />
  )
}

function IconCardsEditor({ items, onChange }: { items: IconCard[]; onChange: (v: IconCard[]) => void }) {
  const iconOptions = Object.entries(CARD_ICONS).map(([value, i]) => ({ value, label: i.label }))
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={() => ({ title: '', desc: '', icon: 'star' })}
      addLabel="+ Add card"
      titleOf={(c) => c.title}
      render={(c, set) => (
        <>
          <Grid>
            <Text label="Title" value={c.title} onChange={(v) => set({ title: v })} />
            <Select label="Icon" value={c.icon} options={iconOptions} onChange={(v) => set({ icon: v })} />
          </Grid>
          <Text label="Description" value={c.desc} onChange={(v) => set({ desc: v })} multiline />
        </>
      )}
    />
  )
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

function ProjectsEditor({ items, onChange }: { items: Project[]; onChange: (v: Project[]) => void }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      addLabel="+ Add project"
      newItem={() => ({
        slug: '',
        name: '',
        tagline: '',
        description: '',
        features: [],
        stack: [],
        repo: '',
        demo: null,
        status: 'operational',
        image: '',
        category: '',
      })}
      titleOf={(p) => p.name}
      render={(p, set) => (
        <>
          <Grid>
            <Text
              label="Project name"
              value={p.name}
              onChange={(v) => set(p.slug && p.slug !== slugify(p.name) ? { name: v } : { name: v, slug: slugify(v) })}
            />
            <Text
              label="Slug (URL)"
              value={p.slug}
              onChange={(v) => set({ slug: slugify(v) })}
              hint={`Page: /work/${p.slug || '…'}`}
            />
            <Text label="Tagline" value={p.tagline} onChange={(v) => set({ tagline: v })} />
            <Text label="Category" value={p.category} onChange={(v) => set({ category: v })} />
          </Grid>
          <Text label="Description" value={p.description} onChange={(v) => set({ description: v })} multiline />
          <StringList label="Features" value={p.features} onChange={(v) => set({ features: v })} addLabel="+ Add feature" />
          <Tags label="Tech stack" value={p.stack} onChange={(v) => set({ stack: v })} />
          <Grid>
            <Text label="GitHub repo link" value={p.repo} onChange={(v) => set({ repo: v })} placeholder="https://github.com/…" />
            <Text
              label="Live demo link"
              value={p.demo ?? ''}
              onChange={(v) => set({ demo: v.trim() ? v : null })}
              placeholder="Leave empty if there is no demo"
            />
            <Select
              label="Status"
              value={p.status}
              onChange={(v) => set({ status: v as Project['status'] })}
              options={[
                { value: 'operational', label: 'Operational (live)' },
                { value: 'prototype', label: 'Prototype' },
                { value: 'concept', label: 'Concept' },
              ]}
            />
          </Grid>
          <FileField
            label="Cover image"
            value={p.image}
            onChange={(v) => set({ image: v })}
            accept="image/png,image/jpeg,image/webp,image/gif"
            kind="image"
            hint="WEBP or JPG works best, under 3 MB."
          />
        </>
      )}
    />
  )
}

function SkillsEditor({ items, onChange }: { items: SkillGroup[]; onChange: (v: SkillGroup[]) => void }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={() => ({ category: '', items: [] })}
      addLabel="+ Add skill group"
      titleOf={(g) => `${g.category} (${g.items.length})`}
      render={(g, set) => {
        const missing = g.items.filter((i) => !techIcons[i])
        return (
          <>
            <Text label="Group name" value={g.category} onChange={(v) => set({ category: v })} />
            <Tags label="Skills" value={g.items} onChange={(v) => set({ items: v })} />
            {missing.length > 0 && (
              <p className="text-[12px] text-muted/80">
                No logo available for these, so they won't appear in the toolkit grid (they still show on the Resume page): {missing.join(', ')}
              </p>
            )}
          </>
        )
      }}
    />
  )
}

function CertificationsEditor({ items, onChange }: { items: Certification[]; onChange: (v: Certification[]) => void }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={() => ({ name: '', issuer: '', url: '' })}
      addLabel="+ Add certificate"
      titleOf={(c) => c.name}
      render={(c, set) => (
        <>
          <Text label="Certificate name" value={c.name} onChange={(v) => set({ name: v })} />
          <Grid>
            <Text label="Issuer" value={c.issuer} onChange={(v) => set({ issuer: v })} />
            <Text label="Link" value={c.url} onChange={(v) => set({ url: v })} />
          </Grid>
        </>
      )}
    />
  )
}

function NotesEditor({ items, onChange }: { items: Note[]; onChange: (v: Note[]) => void }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={() => ({ slug: '', title: '', category: '', readTime: '3 min', summary: '', body: [''] })}
      addLabel="+ Add note"
      titleOf={(n) => n.title}
      render={(n, set) => (
        <>
          <Grid>
            <Text
              label="Title"
              value={n.title}
              onChange={(v) => set(n.slug && n.slug !== slugify(n.title) ? { title: v } : { title: v, slug: slugify(v) })}
            />
            <Text label="Slug (URL)" value={n.slug} onChange={(v) => set({ slug: slugify(v) })} hint={`Page: /notes/${n.slug || '…'}`} />
            <Text label="Category" value={n.category} onChange={(v) => set({ category: v })} />
            <Text label="Read time" value={n.readTime} onChange={(v) => set({ readTime: v })} />
          </Grid>
          <Text label="Summary" value={n.summary} onChange={(v) => set({ summary: v })} multiline />
          <StringList label="Paragraphs" value={n.body} onChange={(v) => set({ body: v })} multiline addLabel="+ Add paragraph" />
        </>
      )}
    />
  )
}

// ---------------------------------------------------------------- tabs

type Edit = (fn: (d: SiteContent) => void) => void

const TABS: { id: string; label: string; render: (c: SiteContent, edit: Edit) => React.ReactNode }[] = [
  {
    id: 'profile',
    label: 'Profile & links',
    render: (c, edit) => (
      <Section title="Profile">
        <Grid>
          {(
            [
              ['name', 'Name'],
              ['role', 'Role'],
              ['university', 'University'],
              ['graduation', 'Graduation year'],
              ['location', 'Location'],
              ['email', 'Email'],
              ['whatsapp', 'WhatsApp link'],
              ['github', 'GitHub link'],
              ['linkedin', 'LinkedIn link'],
              ['instagram', 'Instagram link'],
            ] as const
          ).map(([k, label]) => (
            <Text key={k} label={label} value={c.profile[k]} onChange={(v) => edit((d) => void (d.profile[k] = v))} />
          ))}
        </Grid>
        <Text label="Headline" value={c.profile.headline} onChange={(v) => edit((d) => void (d.profile.headline = v))} />
      </Section>
    ),
  },
  {
    id: 'home',
    label: 'Home page',
    render: (c, edit) => (
      <>
        <Section title="Hero (top of the page)">
          <Text label="Headline (line 1)" value={c.hero.headline} onChange={(v) => edit((d) => void (d.hero.headline = v))} />
          <Text label="Headline (italic line 2)" value={c.hero.headlineEmphasis} onChange={(v) => edit((d) => void (d.hero.headlineEmphasis = v))} />
          <Text label="Subtitle" value={c.hero.subtitle} onChange={(v) => edit((d) => void (d.hero.subtitle = v))} multiline />
          <Grid>
            <Text label="Main button" value={c.hero.primaryButton} onChange={(v) => edit((d) => void (d.hero.primaryButton = v))} />
            <Text label="Second button" value={c.hero.secondaryButton} onChange={(v) => edit((d) => void (d.hero.secondaryButton = v))} />
          </Grid>
          <StringList label="Tags (line under the buttons)" value={c.hero.tags} onChange={(v) => edit((d) => void (d.hero.tags = v))} />
        </Section>
        <Section title="Section headings">
          <Grid>
            <Text label="Work: small label" value={c.home.workEyebrow} onChange={(v) => edit((d) => void (d.home.workEyebrow = v))} />
            <Text label="Work: title" value={c.home.workTitle} onChange={(v) => edit((d) => void (d.home.workTitle = v))} />
            <Text label="What I do: small label" value={c.home.whatIDoEyebrow} onChange={(v) => edit((d) => void (d.home.whatIDoEyebrow = v))} />
            <Text label="What I do: title" value={c.home.whatIDoTitle} onChange={(v) => edit((d) => void (d.home.whatIDoTitle = v))} />
            <Text label="Toolkit: small label" value={c.home.toolkitEyebrow} onChange={(v) => edit((d) => void (d.home.toolkitEyebrow = v))} />
            <Text label="Toolkit: title" value={c.home.toolkitTitle} onChange={(v) => edit((d) => void (d.home.toolkitTitle = v))} />
            <Text label="Exploring: small label" value={c.home.exploringEyebrow} onChange={(v) => edit((d) => void (d.home.exploringEyebrow = v))} />
            <Text label="Exploring: title" value={c.home.exploringTitle} onChange={(v) => edit((d) => void (d.home.exploringTitle = v))} />
          </Grid>
        </Section>
        <Section title="What I do (cards)">
          <IconCardsEditor items={c.home.whatIDo} onChange={(v) => edit((d) => void (d.home.whatIDo = v))} />
        </Section>
        <Section title="Currently exploring (cards)">
          <IconCardsEditor items={c.home.exploring} onChange={(v) => edit((d) => void (d.home.exploring = v))} />
        </Section>
        <Section title="Contact box (end of the page)">
          <Text label="Badge" value={c.home.ctaBadge} onChange={(v) => edit((d) => void (d.home.ctaBadge = v))} />
          <Grid>
            <Text label="Title start" value={c.home.ctaTitle} onChange={(v) => edit((d) => void (d.home.ctaTitle = v))} />
            <Text label="Title (blue italic word)" value={c.home.ctaTitleEmphasis} onChange={(v) => edit((d) => void (d.home.ctaTitleEmphasis = v))} />
            <Text label="Title end (line 2)" value={c.home.ctaTitleEnd} onChange={(v) => edit((d) => void (d.home.ctaTitleEnd = v))} />
            <Text label="Button" value={c.home.ctaButton} onChange={(v) => edit((d) => void (d.home.ctaButton = v))} />
          </Grid>
          <Text label="Text" value={c.home.ctaText} onChange={(v) => edit((d) => void (d.home.ctaText = v))} multiline />
        </Section>
      </>
    ),
  },
  {
    id: 'about',
    label: 'About',
    render: (c, edit) => (
      <>
        <Section title="About intro">
          <Grid>
            <Text label="Small label" value={c.about.eyebrow} onChange={(v) => edit((d) => void (d.about.eyebrow = v))} />
            <Text label="Title" value={c.about.title} onChange={(v) => edit((d) => void (d.about.title = v))} />
          </Grid>
          <StringList label="Bio paragraphs" value={c.about.paragraphs} multiline onChange={(v) => edit((d) => void (d.about.paragraphs = v))} addLabel="+ Add paragraph" />
          <Text label="Interests heading" value={c.about.interestsTitle} onChange={(v) => edit((d) => void (d.about.interestsTitle = v))} />
          <StringList label="Technical interests" value={c.about.interests} onChange={(v) => edit((d) => void (d.about.interests = v))} />
          <FileField
            label="Portrait photo"
            value={c.about.portrait}
            onChange={(v) => edit((d) => void (d.about.portrait = v))}
            accept="image/png,image/jpeg,image/webp"
            kind="image"
          />
          <Toggle label="Show signature on photo" value={c.about.showSignature} onChange={(v) => edit((d) => void (d.about.showSignature = v))} />
        </Section>
        <Section title="Skills (About page tags)">
          <Tags label="Skills" value={c.linkedinSkills} onChange={(v) => edit((d) => void (d.linkedinSkills = v))} />
        </Section>
      </>
    ),
  },
  {
    id: 'projects',
    label: 'Projects',
    render: (c, edit) => (
      <Section title="Projects (shown on the site in this order)">
        <ProjectsEditor items={c.projects} onChange={(v) => edit((d) => void (d.projects = v))} />
      </Section>
    ),
  },
  {
    id: 'experience',
    label: 'Experience & education',
    render: (c, edit) => (
      <>
        <Section title="Experience">
          <TimelineEditor items={c.experience} onChange={(v) => edit((d) => void (d.experience = v))} addLabel="+ Add experience" />
        </Section>
        <Section title="Education timeline">
          <TimelineEditor items={c.timeline} onChange={(v) => edit((d) => void (d.timeline = v))} addLabel="+ Add education" />
        </Section>
      </>
    ),
  },
  {
    id: 'certs',
    label: 'Certifications',
    render: (c, edit) => (
      <Section title="Certifications">
        <CertificationsEditor items={c.certifications} onChange={(v) => edit((d) => void (d.certifications = v))} />
      </Section>
    ),
  },
  {
    id: 'skills',
    label: 'Tech toolkit',
    render: (c, edit) => (
      <Section title="Skill groups (Home toolkit, Infra, Resume)">
        <SkillsEditor items={c.skillGroups} onChange={(v) => edit((d) => void (d.skillGroups = v))} />
      </Section>
    ),
  },
  {
    id: 'notes',
    label: 'Notes',
    render: (c, edit) => (
      <Section title="Notes / blog">
        <NotesEditor items={c.notes} onChange={(v) => edit((d) => void (d.notes = v))} />
      </Section>
    ),
  },
  {
    id: 'other',
    label: 'Resume, chatbot, footer',
    render: (c, edit) => (
      <>
        <Section title="Resume">
          <FileField
            label="Resume PDF"
            value={c.resume.pdf}
            onChange={(v) => edit((d) => void (d.resume.pdf = v))}
            accept="application/pdf"
            kind="pdf"
          />
          <Text label="Download file name" value={c.resume.downloadName} onChange={(v) => edit((d) => void (d.resume.downloadName = v))} />
        </Section>
        <Section title="Chatbot">
          <Text label="Welcome message" value={c.chatbot.welcome} multiline onChange={(v) => edit((d) => void (d.chatbot.welcome = v))} />
          <StringList label="Suggested questions" value={c.chatbot.suggestedQuestions} onChange={(v) => edit((d) => void (d.chatbot.suggestedQuestions = v))} />
        </Section>
        <Section title="Footer">
          <Text label="Footer tagline" value={c.footer.tagline} onChange={(v) => edit((d) => void (d.footer.tagline = v))} />
        </Section>
      </>
    ),
  },
]

// ---------------------------------------------------------------- page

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
          className="w-full rounded-[10px] border border-border bg-bg px-3 py-2.5 text-ink focus:border-accent/60 focus:outline-none"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {err && <p className="text-[13px] text-red-400">{err}</p>}
        <button className="btn btn-primary justify-center" disabled={busy || !password}>
          {busy ? 'Checking…' : 'Login'}
        </button>
        <Link to="/" className="text-center text-[12.5px] text-muted hover:text-ink">
          ← Back to site
        </Link>
      </form>
    </div>
  )
}

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; commitUrl: string } | { kind: 'error'; message: string }

export default function Admin() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(TOKEN_KEY))
  const [content, setContent] = useState<SiteContent | null>(null)
  const [saved, setSaved] = useState<string>('')
  const [sha, setSha] = useState<string>('')
  const [source, setSource] = useState('')
  const [loadErr, setLoadErr] = useState('')
  const [tab, setTab] = useState(TABS[0].id)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [message, setMessage] = useState('')
  const [previews, setPreviews] = useState<Record<string, string>>({})

  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    document.title = 'Admin'
    return () => meta.remove()
  }, [])

  const logout = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setContent(null)
  }, [])

  const handleErr = useCallback(
    (ex: unknown) => {
      if (ex instanceof ApiError && ex.status === 401) logout()
      return (ex as Error).message
    },
    [logout],
  )

  const load = useCallback(async () => {
    if (!token) return
    setLoadErr('')
    try {
      const data = await api<{ content: SiteContent; sha: string; repo: string; branch: string; tokenSource?: string }>('load', token)
      setContent(data.content)
      setSaved(JSON.stringify(data.content))
      setSha(data.sha)
      setSource(`${data.repo} · ${data.branch}${data.tokenSource ? ` · token: ${data.tokenSource}` : ''}`)
      setStatus({ kind: 'idle' })
    } catch (ex) {
      setLoadErr(handleErr(ex))
    }
  }, [token, handleErr])

  useEffect(() => {
    load()
  }, [load])

  const dirty = useMemo(() => content !== null && JSON.stringify(content) !== saved, [content, saved])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const edit: Edit = useCallback((fn) => {
    setContent((c) => {
      if (!c) return c
      const d = structuredClone(c)
      fn(d)
      return d
    })
  }, [])

  const upload: Uploader = useCallback(
    async (file) => {
      try {
        const dataBase64 = await fileToBase64(file)
        const { url } = await api<{ url: string }>('upload', token, { name: file.name, dataBase64 })
        setPreviews((p) => ({ ...p, [url]: URL.createObjectURL(file) }))
        return url
      } catch (ex) {
        throw new Error(handleErr(ex))
      }
    },
    [token, handleErr],
  )

  async function save() {
    if (!content) return
    setStatus({ kind: 'saving' })
    try {
      const out = await api<{ sha: string; commitUrl: string }>('save', token, { content, sha, message })
      setSha(out.sha)
      setSaved(JSON.stringify(content))
      setMessage('')
      setStatus({ kind: 'saved', commitUrl: out.commitUrl })
    } catch (ex) {
      setStatus({ kind: 'error', message: handleErr(ex) })
    }
  }

  if (!token) {
    return (
      <Login
        onToken={(t) => {
          sessionStorage.setItem(TOKEN_KEY, t)
          setToken(t)
        }}
      />
    )
  }

  if (!content) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center">
        {loadErr ? (
          <>
            <p className="text-red-400 max-w-[460px]">{loadErr}</p>
            <div className="flex gap-3">
              <button className="btn btn-outline" onClick={load}>Retry</button>
              <button className="btn btn-outline" onClick={logout}>Logout</button>
            </div>
          </>
        ) : (
          <p className="text-muted">Loading content…</p>
        )}
      </div>
    )
  }

  const active = TABS.find((t) => t.id === tab) ?? TABS[0]

  return (
    <UploadContext.Provider value={{ upload, previews }}>
      <div className="min-h-screen">
        <header className="sticky top-0 z-20 border-b border-border bg-bg/90 backdrop-blur-md">
          <div className="max-w-[1280px] mx-auto px-5 py-3 flex flex-wrap items-center gap-3">
            <div className="mr-auto">
              <h1 className="text-[15px] font-semibold text-white">Site admin</h1>
              <p className="text-[11.5px] text-muted font-mono">{source}</p>
            </div>
            <input
              className="w-full sm:w-[260px] order-last sm:order-none rounded-[10px] border border-border bg-bg px-3 py-2 text-[13px] text-ink placeholder:text-muted/50 focus:border-accent/60 focus:outline-none"
              placeholder="What did you change? (optional)"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <button className="btn btn-primary" disabled={!dirty || status.kind === 'saving'} onClick={save}>
              {status.kind === 'saving' ? 'Saving…' : dirty ? 'Save & publish' : 'Saved'}
            </button>
            <a href="/" target="_blank" rel="noreferrer" className="btn btn-outline">Site ↗</a>
            <button className="text-[13px] text-muted hover:text-ink" onClick={logout}>Logout</button>
          </div>
          {status.kind === 'saved' && !dirty && (
            <div className="bg-accent/10 border-t border-accent/30 text-[13px] text-ink px-5 py-2 text-center">
              Saved ✓ The site will update in about 1–2 minutes.{' '}
              <a href={status.commitUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">View commit ↗</a>
            </div>
          )}
          {status.kind === 'error' && (
            <div className="bg-red-500/10 border-t border-red-500/30 text-[13px] text-red-300 px-5 py-2 text-center">{status.message}</div>
          )}
        </header>

        <div className="max-w-[1280px] mx-auto px-5 py-6 grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6">
          <nav className="flex md:flex-col gap-1.5 overflow-x-auto md:sticky md:top-[88px] md:self-start">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`shrink-0 text-left px-3.5 py-2 rounded-[10px] text-[13.5px] transition-colors ${
                  t.id === active.id ? 'bg-accent/15 text-white border border-accent/40' : 'text-muted hover:text-ink border border-transparent'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <main className="flex flex-col gap-5 min-w-0">{active.render(content, edit)}</main>
        </div>
      </div>
    </UploadContext.Provider>
  )
}
