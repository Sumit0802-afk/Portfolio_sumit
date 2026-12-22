import type { IncomingMessage, ServerResponse } from 'node:http'
import { adminConfigured, checkPassword, issueToken, verifyToken } from './_lib/adminAuth.js'
import { cleanSiteContent, validateSiteContent } from './_lib/contentSchema.js'
import { countSince, db, dbConfigured, DbError, hashIp, logActivity } from './_lib/db.js'
import {
  deleteFile,
  GithubError,
  latestDeployment,
  listCommits,
  listDir,
  readFile,
  resolveRepo,
  writeFile,
  type RepoTarget,
} from './_lib/githubContent.js'
import { getClientIp } from './_lib/security.js'

// Admin API for the /admin page. One function, picked by ?action=.
// Everything except `login` needs `Authorization: Bearer <token>`.
//
//   POST login            { password }                    -> { token }
//   GET  load                                             -> { content, sha, draft, db, ... }
//   POST save             { content, sha, message }       -> publish: commit site.json
//   POST draft.save       { content, baseSha }            -> store draft in Supabase
//   POST draft.discard                                    -> delete draft
//   POST upload           { name, dataBase64 }            -> commit file to public/uploads
//   GET  media                                            -> files in public/uploads, projects, profile
//   POST media.delete     { path, sha }                   -> delete an unused upload
//   GET  dashboard                                        -> message counts, activity, commits, deploy state
//   GET  messages         ?status=&q=&page=&pageSize=      -> contact form inbox
//   POST messages.update  { id, status }
//   POST messages.delete  { id }
//   GET  activity         ?page=
//
// Env vars: see docs/ADMIN_SETUP.md.

const CONTENT_PATH = 'src/content/site.json'
const UPLOAD_DIR = 'public/uploads'
const MEDIA_DIRS = ['public/uploads', 'public/projects', 'public/profile']
const MAX_CONTENT_BYTES = 1_000_000
const MAX_UPLOAD_BYTES = 3_000_000
const DRAFT_ID = 'site'

const UPLOAD_TYPES: Record<string, number[][]> = {
  png: [[0x89, 0x50, 0x4e, 0x47]],
  jpg: [[0xff, 0xd8, 0xff]],
  jpeg: [[0xff, 0xd8, 0xff]],
  webp: [[0x52, 0x49, 0x46, 0x46]],
  gif: [[0x47, 0x49, 0x46, 0x38]],
  pdf: [[0x25, 0x50, 0x44, 0x46]],
}

interface Req extends IncomingMessage {
  body?: unknown
  query?: Record<string, string | string[]>
  headers: Record<string, string | string[] | undefined>
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

function send(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Robots-Tag', 'noindex')
  res.end(JSON.stringify(data))
}

async function readBody(req: Req): Promise<Record<string, unknown>> {
  try {
    if (req.body !== undefined) {
      const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
      return (b ?? {}) as Record<string, unknown>
    }
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const raw = Buffer.concat(chunks).toString('utf8')
    return raw ? JSON.parse(raw) : {}
  } catch {
    throw new HttpError(400, 'Invalid JSON.')
  }
}

function param(req: Req, url: URL, name: string): string {
  const q = req.query?.[name]
  return (Array.isArray(q) ? q[0] : q) ?? url.searchParams.get(name) ?? ''
}

// ---------------------------------------------------------------- login limits

const LOGIN_WINDOW_MS = 15 * 60 * 1000
const MAX_LOGIN_FAILURES = 8
const memoryFailures = new Map<string, number[]>()

async function loginBlocked(ipHash: string): Promise<boolean> {
  if (dbConfigured()) {
    try {
      return (await countSince('admin_login_attempts', ipHash, LOGIN_WINDOW_MS, { success: 'eq.false' })) >= MAX_LOGIN_FAILURES
    } catch (err) {
      console.warn('[admin] login limit check failed, using memory:', (err as Error).message)
    }
  }
  const list = (memoryFailures.get(ipHash) ?? []).filter((t) => Date.now() - t < LOGIN_WINDOW_MS)
  memoryFailures.set(ipHash, list)
  return list.length >= MAX_LOGIN_FAILURES
}

async function recordLogin(ipHash: string, success: boolean) {
  if (!success) memoryFailures.set(ipHash, [...(memoryFailures.get(ipHash) ?? []), Date.now()])
  if (!dbConfigured()) return
  try {
    await db('POST', 'admin_login_attempts', { body: { ip_hash: ipHash, success }, prefer: 'return=minimal' })
  } catch (err) {
    console.warn('[admin] could not record login attempt:', (err as Error).message)
  }
}

// ---------------------------------------------------------------- helpers

function repoTarget(): RepoTarget {
  const t = resolveRepo()
  if ('error' in t) throw new HttpError(503, t.error)
  return t
}

function validated(content: unknown): { clean: unknown; text: string } {
  const clean = cleanSiteContent(content)
  const problem = validateSiteContent(clean)
  if (problem) throw new HttpError(400, problem)
  const text = JSON.stringify(clean, null, 2) + '\n'
  if (Buffer.byteLength(text) > MAX_CONTENT_BYTES) throw new HttpError(413, 'Content is too large.')
  return { clean, text }
}

async function loadDraft() {
  if (!dbConfigured()) return null
  try {
    const { rows } = await db<Array<{ content: unknown; base_sha: string; updated_at: string }>>('GET', 'content_drafts', {
      query: { select: 'content,base_sha,updated_at', id: `eq.${DRAFT_ID}` },
    })
    return rows[0] ? { content: rows[0].content, baseSha: rows[0].base_sha, updatedAt: rows[0].updated_at } : null
  } catch (err) {
    return { error: (err as Error).message }
  }
}

function githubFailure(err: GithubError, target: RepoTarget): HttpError {
  if (err.status === 409) return new HttpError(409, 'Content changed on GitHub since you loaded it. Reload the admin page and try again.')
  const where = `Repo: ${target.repo} · branch: ${target.branch} · token from: ${target.tokenSource}.`
  const github = `GitHub said: ${err.status} "${err.githubMessage}"${err.neededPermissions ? ` (needs: ${err.neededPermissions})` : ''}.`
  const hints: Record<number, string> = {
    401: 'The token is invalid or expired. Create a new one, paste it into Vercel, and redeploy.',
    403: 'The token can read but not write. Give it Contents "Read and write" on this repo (or use a classic token with the repo scope), then redeploy on Vercel.',
    404: 'GitHub shows repos the token cannot access as 404. Check GITHUB_REPO is exactly owner/repo and the token includes this repo.',
    422: 'GitHub refused the write. If the branch is protected, allow direct pushes or set GITHUB_BRANCH to another branch.',
  }
  console.error('[admin]', err.status, err.githubMessage, err.neededPermissions)
  return new HttpError(502, [hints[err.status], github, where].filter(Boolean).join(' '))
}

function requireDb() {
  if (!dbConfigured()) {
    throw new HttpError(503, 'Database is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel and run supabase/admin.sql.')
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------------------------------------------------------------- handler

export default async function handler(req: Req, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const action = param(req, url, 'action')
  const method = req.method ?? 'GET'
  const needs = (m: 'GET' | 'POST') => {
    if (method !== m) throw new HttpError(405, `Use ${m}.`)
  }
  let target: RepoTarget | null = null

  try {
    if (!adminConfigured()) {
      throw new HttpError(503, 'Admin is not set up yet: add ADMIN_PASSWORD in Vercel environment variables.')
    }

    if (action === 'login') {
      needs('POST')
      const ipHash = hashIp(getClientIp(req.headers))
      if (await loginBlocked(ipHash)) throw new HttpError(429, 'Too many wrong attempts. Try again in 15 minutes.')
      const body = await readBody(req)
      const ok = checkPassword(body.password)
      await recordLogin(ipHash, ok)
      if (!ok) {
        await logActivity('login.failed')
        throw new HttpError(401, 'Wrong password.')
      }
      await logActivity('login')
      return send(res, 200, { token: issueToken() })
    }

    if (!verifyToken(req.headers.authorization)) throw new HttpError(401, 'Session expired. Log in again.')

    switch (action) {
      case 'load': {
        needs('GET')
        target = repoTarget()
        const [file, draft] = await Promise.all([readFile(target, CONTENT_PATH), loadDraft()])
        if (!file) throw new HttpError(404, `${CONTENT_PATH} not found on branch ${target.branch}.`)
        return send(res, 200, {
          content: JSON.parse(file.text),
          sha: file.sha,
          repo: target.repo,
          branch: target.branch,
          tokenSource: target.tokenSource,
          db: dbConfigured(),
          draft,
        })
      }

      case 'save': {
        needs('POST')
        target = repoTarget()
        const body = await readBody(req)
        const { text } = validated(body.content)
        const sha = typeof body.sha === 'string' ? body.sha : undefined
        const summary = typeof body.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 120) : 'Update site content'
        const out = await writeFile(target, CONTENT_PATH, Buffer.from(text).toString('base64'), `admin: ${summary}`, sha)
        if (dbConfigured()) {
          await db('DELETE', 'content_drafts', { query: { id: `eq.${DRAFT_ID}` } }).catch((e) => console.warn('[admin] draft cleanup failed', e))
        }
        await logActivity('publish', summary)
        return send(res, 200, out)
      }

      case 'draft.save': {
        needs('POST')
        requireDb()
        const body = await readBody(req)
        const { clean } = validated(body.content)
        const baseSha = typeof body.baseSha === 'string' ? body.baseSha : ''
        const updatedAt = new Date().toISOString()
        await db('POST', 'content_drafts', {
          query: { on_conflict: 'id' },
          body: { id: DRAFT_ID, content: clean, base_sha: baseSha, updated_at: updatedAt },
          prefer: 'resolution=merge-duplicates,return=minimal',
        })
        await logActivity('draft.save')
        return send(res, 200, { updatedAt })
      }

      case 'draft.discard': {
        needs('POST')
        requireDb()
        await db('DELETE', 'content_drafts', { query: { id: `eq.${DRAFT_ID}` } })
        await logActivity('draft.discard')
        return send(res, 200, { ok: true })
      }

      case 'upload': {
        needs('POST')
        target = repoTarget()
        const body = await readBody(req)
        const name = typeof body.name === 'string' ? body.name : ''
        const data = typeof body.dataBase64 === 'string' ? body.dataBase64 : ''
        const ext = name.split('.').pop()?.toLowerCase() ?? ''
        const magic = UPLOAD_TYPES[ext]
        if (!magic) throw new HttpError(400, 'Only PNG, JPG, WEBP, GIF or PDF files can be uploaded.')
        const bytes = Buffer.from(data, 'base64')
        if (!bytes.length) throw new HttpError(400, 'Empty file.')
        if (bytes.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'File is larger than 3 MB. Compress it and try again.')
        if (!magic.some((m) => m.every((b, i) => bytes[i] === b))) throw new HttpError(400, 'File contents do not match its extension.')
        const base =
          name
            .slice(0, -(ext.length + 1))
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 60) || 'file'
        const fileName = `${base}-${Date.now().toString(36)}.${ext}`
        const out = await writeFile(target, `${UPLOAD_DIR}/${fileName}`, bytes.toString('base64'), `admin: upload ${fileName}`)
        await logActivity('upload', fileName)
        return send(res, 200, { url: `/uploads/${fileName}`, path: `${UPLOAD_DIR}/${fileName}`, commitUrl: out.commitUrl })
      }

      case 'media': {
        needs('GET')
        target = repoTarget()
        const t = target
        const lists = await Promise.all(MEDIA_DIRS.map((d) => listDir(t, d)))
        const files = lists.flat().filter((f) => f.name !== '.gitkeep')
        return send(res, 200, {
          files: files.map((f) => ({
            ...f,
            url: '/' + f.path.replace(/^public\//, ''),
            deletable: f.path.startsWith(`${UPLOAD_DIR}/`),
          })),
        })
      }

      case 'media.delete': {
        needs('POST')
        target = repoTarget()
        const body = await readBody(req)
        const path = typeof body.path === 'string' ? body.path : ''
        const sha = typeof body.sha === 'string' ? body.sha : ''
        if (!/^public\/uploads\/[a-z0-9-]+\.(png|jpe?g|webp|gif|pdf)$/.test(path) || !sha) {
          throw new HttpError(400, 'Only files in public/uploads can be deleted.')
        }
        // Refuse to delete a file the published content still points to.
        const file = await readFile(target, CONTENT_PATH)
        const publicUrl = '/' + path.replace(/^public\//, '')
        if (file && file.text.includes(`"${publicUrl}`)) {
          throw new HttpError(409, 'This file is still used on the site. Replace it in the content first, publish, then delete it.')
        }
        const out = await deleteFile(target, path, sha, `admin: delete ${path.split('/').pop()}`)
        await logActivity('media.delete', path)
        return send(res, 200, out)
      }

      case 'dashboard': {
        needs('GET')
        target = repoTarget()
        const t = target
        const [commits, deployment, messages, activity] = await Promise.all([
          listCommits(t, 8),
          latestDeployment(t),
          dbConfigured()
            ? Promise.all(
                ['new', 'read', 'archived'].map((s) =>
                  db('GET', 'contact_messages', { query: { select: 'id', status: `eq.${s}`, limit: 1 }, count: true }).then((r) => r.total ?? 0),
                ),
              ).then(([n, r, a]) => ({ new: n, read: r, archived: a, total: n + r + a }))
              .catch((e: Error) => ({ error: e.message }))
            : null,
          dbConfigured()
            ? db('GET', 'admin_activity', { query: { select: 'created_at,action,detail', order: 'created_at.desc', limit: 8 } })
                .then((r) => r.rows)
                .catch((e: Error) => ({ error: e.message }))
            : null,
        ])
        return send(res, 200, { commits, deployment, messages, activity, db: dbConfigured() })
      }

      case 'messages': {
        needs('GET')
        requireDb()
        const status = param(req, url, 'status')
        const q = param(req, url, 'q').trim().slice(0, 100)
        const page = Math.max(1, Number(param(req, url, 'page')) || 1)
        const pageSize = Math.min(50, Math.max(5, Number(param(req, url, 'pageSize')) || 20))
        const query: Record<string, string | number> = {
          select: 'id,created_at,name,email,project_type,message,status',
          order: 'created_at.desc',
          limit: pageSize,
          offset: (page - 1) * pageSize,
        }
        if (['new', 'read', 'archived'].includes(status)) query.status = `eq.${status}`
        if (q) {
          // PostgREST "or" filter; strip characters that have meaning in its syntax.
          const safe = q.replace(/[(),*%\\]/g, ' ').trim()
          if (safe) query.or = `(name.ilike.*${safe}*,email.ilike.*${safe}*,message.ilike.*${safe}*)`
        }
        const { rows, total } = await db('GET', 'contact_messages', { query, count: true })
        return send(res, 200, { messages: rows, total: total ?? 0, page, pageSize })
      }

      case 'messages.update': {
        needs('POST')
        requireDb()
        const body = await readBody(req)
        const id = String(body.id ?? '')
        const status = String(body.status ?? '')
        if (!UUID.test(id) || !['new', 'read', 'archived'].includes(status)) throw new HttpError(400, 'Invalid message or status.')
        const { rows } = await db<unknown[]>('PATCH', 'contact_messages', {
          query: { id: `eq.${id}` },
          body: { status },
          prefer: 'return=representation',
        })
        if (!rows.length) throw new HttpError(404, 'Message not found.')
        await logActivity('message.' + status, id)
        return send(res, 200, { ok: true })
      }

      case 'messages.delete': {
        needs('POST')
        requireDb()
        const body = await readBody(req)
        const id = String(body.id ?? '')
        if (!UUID.test(id)) throw new HttpError(400, 'Invalid message.')
        const { rows } = await db<unknown[]>('DELETE', 'contact_messages', { query: { id: `eq.${id}` }, prefer: 'return=representation' })
        if (!rows.length) throw new HttpError(404, 'Message not found.')
        await logActivity('message.delete', id)
        return send(res, 200, { ok: true })
      }

      case 'activity': {
        needs('GET')
        requireDb()
        const page = Math.max(1, Number(param(req, url, 'page')) || 1)
        const pageSize = 25
        const { rows, total } = await db('GET', 'admin_activity', {
          query: { select: 'created_at,action,detail', order: 'created_at.desc', limit: pageSize, offset: (page - 1) * pageSize },
          count: true,
        })
        return send(res, 200, { activity: rows, total: total ?? 0, page, pageSize })
      }

      default:
        throw new HttpError(400, 'Unknown action.')
    }
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message })
    if (err instanceof GithubError && target) {
      const e = githubFailure(err, target)
      return send(res, e.status, { error: e.message })
    }
    if (err instanceof DbError) {
      console.error('[admin] db', err.status, err.message)
      return send(res, 502, { error: `Database error: ${err.message}` })
    }
    console.error('[admin]', err)
    return send(res, 500, { error: 'Something went wrong on the server. Check the Vercel function logs.' })
  }
}
