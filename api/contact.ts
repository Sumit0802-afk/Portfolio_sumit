import type { IncomingMessage, ServerResponse } from 'node:http'
import { countSince, db, dbConfigured, hashIp } from './_lib/db.js'
import { getClientIp } from './_lib/security.js'

// Stores contact form submissions in Supabase so they show up in the admin
// inbox. Email delivery is handled separately by the form (Web3Forms).

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_PER_HOUR = 5

interface Req extends IncomingMessage {
  body?: unknown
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
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > 20_000) throw new Error('too large')
    chunks.push(c as Buffer)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : {}
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '')

export default async function handler(req: Req, res: ServerResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' })
  if (!dbConfigured()) return send(res, 503, { error: 'Message storage is not configured.' })

  let body: Record<string, unknown>
  try {
    body = await readBody(req)
  } catch {
    return send(res, 400, { error: 'Invalid request.' })
  }

  // Honeypot: real visitors never fill this hidden field.
  if (clean(body.website, 200)) return send(res, 200, { ok: true })

  const name = clean(body.name, 120)
  const email = clean(body.email, 200)
  const projectType = clean(body.projectType, 80)
  const message = clean(body.message, 5000)
  if (!name || !email || !message) return send(res, 400, { error: 'Name, email and message are required.' })
  if (!EMAIL_RE.test(email)) return send(res, 400, { error: 'Enter a valid email address.' })

  const ipHash = hashIp(getClientIp(req.headers))
  try {
    if ((await countSince('contact_messages', ipHash, 60 * 60 * 1000)) >= MAX_PER_HOUR) {
      return send(res, 429, { error: 'Too many messages from this network. Please try again later or email directly.' })
    }
    await db('POST', 'contact_messages', {
      body: { name, email, project_type: projectType, message, ip_hash: ipHash },
      prefer: 'return=minimal',
    })
    return send(res, 200, { ok: true })
  } catch (err) {
    console.error('[contact] store failed', (err as Error).message)
    return send(res, 502, { error: 'Could not save the message.' })
  }
}
