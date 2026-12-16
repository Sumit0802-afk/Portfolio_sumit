import { createHmac, timingSafeEqual } from 'node:crypto'

// Admin sessions are stateless: the token is `<expiry>.<hmac(expiry)>`, signed
// with ADMIN_SESSION_SECRET (falls back to ADMIN_PASSWORD). Changing either
// env var logs every open admin session out.

const SESSION_MS = 12 * 60 * 60 * 1000

function secret(): string | null {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || null
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

function sign(payload: string, key: string): string {
  return createHmac('sha256', key).update(payload).digest('base64url')
}

export function adminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD)
}

export function checkPassword(input: unknown): boolean {
  const expected = process.env.ADMIN_PASSWORD
  if (!expected || typeof input !== 'string') return false
  return safeEqual(input, expected)
}

export function issueToken(): string {
  const key = secret()!
  const exp = String(Date.now() + SESSION_MS)
  return `${exp}.${sign(exp, key)}`
}

export function verifyToken(header: string | string[] | undefined): boolean {
  const key = secret()
  if (!key || typeof header !== 'string') return false
  const token = header.replace(/^Bearer\s+/i, '')
  const [exp, sig] = token.split('.')
  if (!exp || !sig || !/^\d+$/.test(exp)) return false
  if (Number(exp) < Date.now()) return false
  return safeEqual(sig, sign(exp, key))
}
