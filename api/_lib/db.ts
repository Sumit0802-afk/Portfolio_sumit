import { createHash } from 'node:crypto'

// Tiny Supabase (PostgREST) client for the admin tables in supabase/admin.sql.
// Uses the service role key, so it must only ever run on the server.

export class DbError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

function config() {
  const url = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  return url && key ? { url, key } : null
}

export function dbConfigured(): boolean {
  return config() !== null
}

type Query = Record<string, string | number | undefined>

export async function db<T = unknown>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  table: string,
  { query, body, prefer, count }: { query?: Query; body?: unknown; prefer?: string; count?: boolean } = {},
): Promise<{ rows: T; total: number | null }> {
  const cfg = config()
  if (!cfg) throw new DbError(503, 'Database is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).')
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) qs.set(k, String(v))
  const preferParts = [prefer, count ? 'count=exact' : ''].filter(Boolean)
  const res = await fetch(`${cfg.url}/rest/v1/${table}?${qs}`, {
    method,
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      'Content-Type': 'application/json',
      ...(preferParts.length ? { Prefer: preferParts.join(',') } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  })
  const text = await res.text()
  if (!res.ok) {
    let msg = text
    try {
      const j = JSON.parse(text) as { message?: string; hint?: string }
      msg = [j.message, j.hint].filter(Boolean).join(' ')
    } catch {
      /* raw text */
    }
    if (/relation .* does not exist|Could not find the table/i.test(msg)) {
      msg = `Table "${table}" is missing. Run supabase/admin.sql in the Supabase SQL editor.`
    }
    throw new DbError(res.status, msg.slice(0, 300))
  }
  let total: number | null = null
  const range = res.headers.get('content-range')
  if (range && range.includes('/')) {
    const n = Number(range.split('/')[1])
    if (Number.isFinite(n)) total = n
  }
  return { rows: (text ? JSON.parse(text) : null) as T, total }
}

// IPs are stored only as salted hashes, enough for rate limits.
export function hashIp(ip: string): string {
  const salt = process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || 'portfolio'
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 32)
}

export async function logActivity(action: string, detail = ''): Promise<void> {
  if (!dbConfigured()) return
  try {
    await db('POST', 'admin_activity', { body: { action, detail: detail.slice(0, 300) }, prefer: 'return=minimal' })
  } catch (err) {
    console.warn('[admin] activity log failed:', (err as Error).message)
  }
}

export async function countSince(table: string, ipHash: string, sinceMs: number, extra: Query = {}): Promise<number> {
  const since = new Date(Date.now() - sinceMs).toISOString()
  const { total } = await db('GET', table, {
    query: { select: 'id', ip_hash: `eq.${ipHash}`, created_at: `gte.${since}`, limit: 1, ...extra },
    count: true,
  })
  return total ?? 0
}
