import React, { useCallback, useEffect, useState } from 'react'
import { api, timeAgo } from './api.ts'
import { ACTION_LABELS } from './Dashboard.tsx'
import { Empty, ErrorBox, Spinner } from './ui.tsx'

export default function Activity({ token, dbReady }: { token: string; dbReady: boolean }) {
  const [page, setPage] = useState(1)
  const [data, setData] = useState<{ activity: { created_at: string; action: string; detail: string }[]; total: number; pageSize: number } | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!dbReady) return
    setLoading(true)
    setErr('')
    try {
      setData(await api('activity', token, undefined, { page }))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [token, page, dbReady])

  useEffect(() => {
    load()
  }, [load])

  if (!dbReady) return <Empty title="Activity log needs the database" text="Connect Supabase (see setup guide) to record admin activity." />
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="flex flex-col gap-4">
      {err && <ErrorBox text={err} onRetry={load} />}
      {loading && !data && <Spinner />}
      {data && data.activity.length === 0 && <Empty title="No activity yet" />}
      {data && data.activity.length > 0 && (
        <div className="rounded-[16px] border border-border bg-bg-raised overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-muted font-mono text-[11.5px] uppercase tracking-wide">
                <th className="px-4 py-2.5 font-normal">When</th>
                <th className="px-4 py-2.5 font-normal">Action</th>
                <th className="px-4 py-2.5 font-normal">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.activity.map((a, i) => (
                <tr key={i}>
                  <td className="px-4 py-2.5 text-muted whitespace-nowrap" title={new Date(a.created_at).toLocaleString()}>
                    {timeAgo(a.created_at)}
                  </td>
                  <td className="px-4 py-2.5 text-ink whitespace-nowrap">{ACTION_LABELS[a.action] ?? a.action}</td>
                  <td className="px-4 py-2.5 text-muted break-all">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > data.pageSize && (
        <div className="flex items-center justify-between text-[13px] text-muted">
          <span>
            Page {page} of {pages}
          </span>
          <div className="flex gap-2">
            <button className="btn btn-outline !py-1.5" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              ← Prev
            </button>
            <button className="btn btn-outline !py-1.5" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
