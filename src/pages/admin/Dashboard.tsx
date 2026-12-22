import React, { useCallback, useEffect, useState } from 'react'
import type { SiteContent } from '../../content/types.ts'
import { api, timeAgo } from './api.ts'
import { Badge, ErrorBox, Spinner } from './ui.tsx'

interface DashboardData {
  commits: { sha: string; message: string; date: string; url: string }[]
  deployment: { state: string; sha: string; url: string | null; createdAt: string } | null
  messages: { new: number; read: number; archived: number; total: number } | { error: string } | null
  activity: { created_at: string; action: string; detail: string }[] | { error: string } | null
  db: boolean
}

const ACTION_LABELS: Record<string, string> = {
  login: 'Logged in',
  'login.failed': 'Failed login attempt',
  publish: 'Published changes',
  'draft.save': 'Saved draft',
  'draft.discard': 'Discarded draft',
  upload: 'Uploaded file',
  'media.delete': 'Deleted file',
  'message.read': 'Marked message read',
  'message.new': 'Marked message unread',
  'message.archived': 'Archived message',
  'message.delete': 'Deleted message',
}

function Stat({ label, value, sub, onClick }: { label: string; value: React.ReactNode; sub?: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      className={`text-left rounded-[16px] border border-border bg-bg-raised p-4 ${onClick ? 'hover:border-accent/50 transition-colors' : ''}`}
    >
      <div className="text-[12px] font-mono uppercase tracking-wide text-muted">{label}</div>
      <div className="text-[28px] font-semibold text-white mt-1 leading-none">{value}</div>
      {sub && <div className="text-[12px] text-muted mt-2">{sub}</div>}
    </Tag>
  )
}

const deployTone = (state: string) => (state === 'success' ? 'ok' : state === 'failure' || state === 'error' ? 'warn' : 'accent')
const deployLabel: Record<string, string> = {
  success: 'Live',
  pending: 'Building',
  in_progress: 'Building',
  queued: 'Queued',
  failure: 'Failed',
  error: 'Failed',
  inactive: 'Replaced',
}

export default function Dashboard({
  token,
  content,
  draftInfo,
  dirty,
  go,
}: {
  token: string
  content: SiteContent
  draftInfo: string
  dirty: boolean
  go: (tab: string) => void
}) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    try {
      setData(await api<DashboardData>('dashboard', token))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    load()
  }, [load])

  const skills = content.skillGroups.reduce((n, g) => n + g.items.length, 0)
  const hidden = content.sections.home.filter((s) => !s.visible).length
  const msgs = data?.messages && !('error' in data.messages) ? data.messages : null

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Projects" value={content.projects.length} onClick={() => go('projects')} />
        <Stat label="Skills" value={skills} sub={`${content.skillGroups.length} groups`} onClick={() => go('skills')} />
        <Stat label="Certifications" value={content.certifications.length} onClick={() => go('certs')} />
        <Stat label="Experience" value={content.experience.length} sub={`${content.timeline.length} education`} onClick={() => go('experience')} />
        <Stat
          label="Messages"
          value={msgs ? msgs.total : data && !data.db ? '—' : loading ? <Spinner /> : '—'}
          sub={msgs ? `${msgs.new} new` : data && !data.db ? 'Database not connected' : undefined}
          onClick={() => go('messages')}
        />
        <Stat label="Notes" value={content.notes.length} onClick={() => go('notes')} />
        <Stat label="Home sections" value={content.sections.home.length - hidden} sub={hidden ? `${hidden} hidden` : 'All shown'} onClick={() => go('settings')} />
        <Stat label="Changes" value={dirty ? 'Unsaved' : draftInfo ? 'Draft' : 'Published'} sub={draftInfo || (dirty ? 'Save a draft or publish' : 'Site matches the editor')} />
      </div>

      {err && <ErrorBox text={err} onRetry={load} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-[18px] border border-border bg-bg-raised p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[15px] font-semibold text-white">Deploys &amp; history</h3>
            <button className="text-[12.5px] text-accent hover:underline" onClick={load} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
          {data?.deployment ? (
            <p className="text-[13px] text-muted mb-3 flex flex-wrap items-center gap-2">
              Latest deploy <Badge tone={deployTone(data.deployment.state)}>{deployLabel[data.deployment.state] ?? data.deployment.state}</Badge>
              <span className="font-mono">{data.deployment.sha}</span> · {timeAgo(data.deployment.createdAt)}
            </p>
          ) : data ? (
            <p className="text-[12.5px] text-muted mb-3">Deploy status isn't available with this token. Check Vercel for build status.</p>
          ) : null}
          {loading && !data ? (
            <Spinner />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {data?.commits.map((c) => (
                <li key={c.sha} className="py-2 flex items-center gap-3 text-[13px]">
                  <a href={c.url} target="_blank" rel="noreferrer" className="font-mono text-accent hover:underline shrink-0">
                    {c.sha}
                  </a>
                  <span className="flex-1 min-w-0 truncate text-ink/90">{c.message}</span>
                  <span className="text-muted shrink-0">{timeAgo(c.date)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-[18px] border border-border bg-bg-raised p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[15px] font-semibold text-white">Recent admin activity</h3>
            {data?.db && (
              <button className="text-[12.5px] text-accent hover:underline" onClick={() => go('activity')}>
                View all
              </button>
            )}
          </div>
          {data && !data.db && <p className="text-[13px] text-muted">Connect Supabase to record admin activity (see setup guide).</p>}
          {data?.activity && 'error' in data.activity && <ErrorBox text={data.activity.error} />}
          {Array.isArray(data?.activity) && data.activity.length === 0 && <p className="text-[13px] text-muted">No activity yet.</p>}
          {Array.isArray(data?.activity) && (
            <ul className="flex flex-col divide-y divide-border">
              {data.activity.map((a, i) => (
                <li key={i} className="py-2 flex items-center gap-3 text-[13px]">
                  <span className="flex-1 min-w-0 truncate text-ink/90">
                    {ACTION_LABELS[a.action] ?? a.action}
                    {a.detail && <span className="text-muted"> · {a.detail}</span>}
                  </span>
                  <span className="text-muted shrink-0">{timeAgo(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
          {data?.messages && 'error' in data.messages && <div className="mt-3"><ErrorBox text={data.messages.error} /></div>}
        </section>
      </div>
    </div>
  )
}

export { ACTION_LABELS }
