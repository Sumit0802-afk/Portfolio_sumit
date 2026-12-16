import type { IncomingMessage, ServerResponse } from 'node:http'
import { adminConfigured, checkPassword, issueToken, verifyToken } from './_lib/adminAuth.js'
import { GithubError, readFile, resolveRepo, writeFile } from './_lib/githubContent.js'
import { getClientIp } from './_lib/security.js'

// Admin API for the /admin page. One function, picked by ?action=:
//   POST login   { password }                      -> { token }
//   GET  load                                     -> { content, sha }
//   POST save    { content, sha }                 -> { sha, commitUrl }
//   POST upload  { name, dataBase64 }             -> { url, commitUrl }
// Everything except login needs `Authorization: Bearer <token>`.
//
// Env vars (Vercel → Project → Settings → Environment Variables):
//   ADMIN_PASSWORD          required, the admin login password
//   GITHUB_CONTENT_TOKEN    required, fine-grained token with Contents: read & write on this repo
//   GITHUB_REPO             optional "owner/repo" (defaults to the repo Vercel deploys from)
//   GITHUB_BRANCH           optional (defaults to the deployed branch, else main)
//   ADMIN_SESSION_SECRET    optional, signs login sessions (defaults to ADMIN_PASSWORD)

const CONTENT_PATH = 'src/content/site.json'
const UPLOAD_DIR = 'public/uploads'
const MAX_CONTENT_BYTES = 1_000_000
const MAX_UPLOAD_BYTES = 3_000_000

const REQUIRED_KEYS: Record<string, 'object' | 'array'> = {
  profile: 'object',
  hero: 'object',
  home: 'object',
  about: 'object',
  linkedinSkills: 'array',
  experience: 'array',
  timeline: 'array',
  certifications: 'array',
  projects: 'array',
  skillGroups: 'array',
  notes: 'array',
  resume: 'object',
  footer: 'object',
  chatbot: 'object',
}

const UPLOAD_TYPES: Record<string, { magic: number[][] }> = {
  png: { magic: [[0x89, 0x50, 0x4e, 0x47]] },
  jpg: { magic: [[0xff, 0xd8, 0xff]] },
  jpeg: { magic: [[0xff, 0xd8, 0xff]] },
  webp: { magic: [[0x52, 0x49, 0x46, 0x46]] },
  gif: { magic: [[0x47, 0x49, 0x46, 0x38]] },
  pdf: { magic: [[0x25, 0x50, 0x44, 0x46]] },
}

interface Req extends IncomingMessage {
  body?: unknown
  query?: Record<string, string | string[]>
  headers: Record<string, string | string[] | undefined>
}

function send(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}

async function readBody(req: Req): Promise<Record<string, unknown>> {
  if (req.body !== undefined) {
    const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    return (b ?? {}) as Record<string, unknown>
  }
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : {}
}

// Light brute-force guard for the login: 8 failed tries per IP per 15 minutes.
const failures = new Map<string, number[]>()
const WINDOW_MS = 15 * 60 * 1000
function tooManyFailures(ip: string): boolean {
  const now = Date.now()
  const list = (failures.get(ip) ?? []).filter((t) => now - t < WINDOW_MS)
  failures.set(ip, list)
  return list.length >= 8
}
function recordFailure(ip: string) {
  failures.set(ip, [...(failures.get(ip) ?? []), Date.now()])
}

const BAD_URL = /^\s*(javascript|data|vbscript):/i
function findUnsafeUrl(value: unknown, path = ''): string | null {
  if (typeof value === 'string') return BAD_URL.test(value) ? path : null
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findUnsafeUrl(value[i], `${path}[${i}]`)
      if (hit) return hit
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const hit = findUnsafeUrl(v, path ? `${path}.${k}` : k)
      if (hit) return hit
    }
  }
  return null
}

function validateContent(content: unknown): string | null {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return 'Content must be an object.'
  const c = content as Record<string, unknown>
  for (const [key, kind] of Object.entries(REQUIRED_KEYS)) {
    const v = c[key]
    if (kind === 'array' ? !Array.isArray(v) : !v || typeof v !== 'object' || Array.isArray(v)) {
      return `"${key}" is missing or has the wrong type.`
    }
  }
  const projects = c.projects as Array<Record<string, unknown>>
  const slugs = new Set<string>()
  for (const p of projects) {
    if (typeof p.slug !== 'string' || !/^[a-z0-9-]+$/.test(p.slug)) {
      return `Project "${p.name ?? '?'}" needs a slug of lowercase letters, numbers and dashes.`
    }
    if (slugs.has(p.slug)) return `Two projects share the slug "${p.slug}".`
    slugs.add(p.slug)
  }
  const unsafe = findUnsafeUrl(content)
  if (unsafe) return `Unsafe link in ${unsafe}.`
  return null
}

function githubFailure(res: ServerResponse, err: unknown, target: { repo: string; branch: string; tokenSource: string }) {
  if (err instanceof GithubError) {
    if (err.status === 409) {
      return send(res, 409, { error: 'Content changed on GitHub since you loaded it. Reload the admin page and try again.' })
    }
    const where = `Repo: ${target.repo} · branch: ${target.branch} · token from: ${target.tokenSource}.`
    const github = `GitHub said: ${err.status} "${err.githubMessage}"${err.neededPermissions ? ` (needs: ${err.neededPermissions})` : ''}.`
    let hint = ''
    if (err.status === 401) {
      hint = 'The token is invalid or expired. Create a new one, paste it into Vercel, and redeploy.'
    } else if (err.status === 403) {
      hint =
        'The token can read but not write. On GitHub, edit the token: Repository access must include this repo, and Repository permissions → Contents must be "Read and write". Then redeploy on Vercel.'
    } else if (err.status === 404) {
      hint =
        'GitHub shows repos the token cannot access as 404. Check GITHUB_REPO is exactly owner/repo, and the token has this repo selected with Contents "Read and write".'
    } else if (err.status === 422) {
      hint = 'GitHub refused the write. If the branch is protected, allow direct pushes or set GITHUB_BRANCH to another branch.'
    }
    console.error('[admin]', err.status, err.githubMessage, err.neededPermissions)
    return send(res, 502, { error: [hint, github, where].filter(Boolean).join(' ') })
  }
  console.error('[admin]', err)
  return send(res, 502, { error: 'GitHub request failed. Try again in a moment.' })
}

export default async function handler(req: Req, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const action = (req.query?.action as string) || url.searchParams.get('action') || ''

  if (!adminConfigured()) {
    return send(res, 503, { error: 'Admin is not set up yet: add ADMIN_PASSWORD in Vercel environment variables.' })
  }

  if (action === 'login') {
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' })
    const ip = getClientIp(req.headers)
    if (tooManyFailures(ip)) return send(res, 429, { error: 'Too many wrong attempts. Try again in 15 minutes.' })
    let body: Record<string, unknown>
    try {
      body = await readBody(req)
    } catch {
      return send(res, 400, { error: 'Invalid JSON.' })
    }
    if (!checkPassword(body.password)) {
      recordFailure(ip)
      return send(res, 401, { error: 'Wrong password.' })
    }
    return send(res, 200, { token: issueToken() })
  }

  if (!verifyToken(req.headers.authorization)) {
    return send(res, 401, { error: 'Session expired. Log in again.' })
  }

  const target = resolveRepo()
  if ('error' in target) return send(res, 503, { error: target.error })

  try {
    if (action === 'load') {
      if (req.method !== 'GET') return send(res, 405, { error: 'Use GET.' })
      const file = await readFile(target, CONTENT_PATH)
      if (!file) return send(res, 404, { error: `${CONTENT_PATH} not found on branch ${target.branch}.` })
      return send(res, 200, {
        content: JSON.parse(file.text),
        sha: file.sha,
        repo: target.repo,
        branch: target.branch,
        tokenSource: target.tokenSource,
      })
    }

    if (action === 'save') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' })
      const body = await readBody(req)
      const problem = validateContent(body.content)
      if (problem) return send(res, 400, { error: problem })
      const text = JSON.stringify(body.content, null, 2) + '\n'
      if (Buffer.byteLength(text) > MAX_CONTENT_BYTES) return send(res, 413, { error: 'Content is too large.' })
      const sha = typeof body.sha === 'string' ? body.sha : undefined
      const summary = typeof body.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 120) : 'Update site content'
      const out = await writeFile(target, CONTENT_PATH, Buffer.from(text).toString('base64'), `admin: ${summary}`, sha)
      return send(res, 200, out)
    }

    if (action === 'upload') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' })
      const body = await readBody(req)
      const name = typeof body.name === 'string' ? body.name : ''
      const data = typeof body.dataBase64 === 'string' ? body.dataBase64 : ''
      const ext = name.split('.').pop()?.toLowerCase() ?? ''
      const type = UPLOAD_TYPES[ext]
      if (!type) return send(res, 400, { error: 'Only PNG, JPG, WEBP, GIF or PDF files can be uploaded.' })
      const bytes = Buffer.from(data, 'base64')
      if (!bytes.length) return send(res, 400, { error: 'Empty file.' })
      if (bytes.length > MAX_UPLOAD_BYTES) return send(res, 413, { error: 'File is larger than 3 MB. Compress it and try again.' })
      if (!type.magic.some((m) => m.every((b, i) => bytes[i] === b))) {
        return send(res, 400, { error: 'File contents do not match its extension.' })
      }
      const base = name
        .slice(0, -(ext.length + 1))
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'file'
      const fileName = `${base}-${Date.now().toString(36)}.${ext}`
      const out = await writeFile(target, `${UPLOAD_DIR}/${fileName}`, bytes.toString('base64'), `admin: upload ${fileName}`)
      return send(res, 200, { url: `/uploads/${fileName}`, commitUrl: out.commitUrl })
    }

    return send(res, 400, { error: 'Unknown action.' })
  } catch (err) {
    if (err instanceof SyntaxError) return send(res, 400, { error: 'Invalid JSON.' })
    return githubFailure(res, err, target)
  }
}
