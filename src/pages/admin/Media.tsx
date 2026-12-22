import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SiteContent } from '../../content/types.ts'
import { api, formatBytes } from './api.ts'
import { MediaImg, type Uploader } from './editors.tsx'
import { inputCls } from './fields.tsx'
import { Badge, Empty, ErrorBox, Spinner, useConfirm, useToast } from './ui.tsx'

interface MediaFile {
  name: string
  path: string
  sha: string
  size: number
  url: string
  deletable: boolean
}

const isImage = (n: string) => /\.(png|jpe?g|webp|gif|svg)$/i.test(n)

export default function Media({ token, content, upload, rawBase }: { token: string; content: SiteContent; upload: Uploader; rawBase: string }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [files, setFiles] = useState<MediaFile[] | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    try {
      const r = await api<{ files: MediaFile[] }>('media', token)
      setFiles(r.files)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    load()
  }, [load])

  // Where each file is referenced in the editor's current content.
  const usage = useMemo(() => {
    const text = JSON.stringify(content)
    const map: Record<string, boolean> = {}
    for (const f of files ?? []) map[f.url] = text.includes(`"${f.url}`)
    return map
  }, [files, content])

  const shown = (files ?? []).filter((f) => !filter || f.name.toLowerCase().includes(filter.toLowerCase()))

  async function remove(f: MediaFile) {
    if (usage[f.url]) {
      toast('error', 'This file is used in your content. Replace it first, publish, then delete it.')
      return
    }
    if (!(await confirm({ title: 'Delete file?', text: `Delete ${f.name} from the repo? This creates a commit and can't be undone from here.`, confirmLabel: 'Delete', danger: true })))
      return
    setBusy(f.path)
    try {
      await api('media.delete', token, { path: f.path, sha: f.sha })
      toast('success', `${f.name} deleted.`)
      setFiles((x) => x && x.filter((y) => y.path !== f.path))
    } catch (e) {
      toast('error', (e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <input className={`${inputCls} sm:max-w-[300px]`} placeholder="Filter by file name…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="flex gap-2 sm:ml-auto">
          <button className="btn btn-outline" onClick={load} disabled={loading}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button className="btn btn-primary" disabled={uploading} onClick={() => inputRef.current?.click()}>
            {uploading ? (
              <>
                <Spinner /> Uploading…
              </>
            ) : (
              'Upload file'
            )}
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            setUploading(true)
            try {
              await upload(file, file.type === 'application/pdf' ? 'pdf' : 'image')
              await load()
            } catch (ex) {
              toast('error', (ex as Error).message)
            } finally {
              setUploading(false)
            }
          }}
        />
      </div>
      <p className="text-[12.5px] text-muted">PNG, JPG, WEBP, GIF or PDF, up to 3 MB. Only files in /uploads can be deleted, and only when nothing on the site uses them.</p>

      {err && <ErrorBox text={err} onRetry={load} />}
      {loading && !files && <Spinner />}
      {files && shown.length === 0 && <Empty title={filter ? 'No files match' : 'No files yet'} />}

      <ul className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
        {shown.map((f) => (
          <li key={f.path} className="rounded-[14px] border border-border bg-bg-raised overflow-hidden flex flex-col">
            <div className="aspect-[4/3] bg-bg flex items-center justify-center">
              {isImage(f.name) ? (
                <MediaImg src={f.url} className="w-full h-full object-cover" />
              ) : (
                <span className="font-mono text-[13px] text-muted">PDF</span>
              )}
            </div>
            <div className="p-3 flex flex-col gap-2 flex-1">
              <span className="text-[12.5px] text-ink break-all leading-snug">{f.name}</span>
              <div className="flex flex-wrap gap-1.5">
                <Badge>{formatBytes(f.size)}</Badge>
                {usage[f.url] ? <Badge tone="ok">In use</Badge> : <Badge>Unused</Badge>}
              </div>
              <div className="mt-auto flex flex-wrap gap-2 text-[12.5px]">
                <button
                  className="text-accent hover:underline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(f.url)
                      toast('success', `Copied ${f.url}`)
                    } catch {
                      toast('error', `Couldn't copy. The path is ${f.url}`)
                    }
                  }}
                >
                  Copy path
                </button>
                <a className="text-accent hover:underline" href={rawBase ? `${rawBase}/${f.path}` : f.url} target="_blank" rel="noreferrer">
                  Open ↗
                </a>
                {f.deletable && (
                  <button className="text-red-300 hover:underline ml-auto disabled:opacity-40" disabled={busy === f.path} onClick={() => remove(f)}>
                    {busy === f.path ? 'Deleting…' : 'Delete'}
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
