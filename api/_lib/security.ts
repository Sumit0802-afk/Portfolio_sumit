export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

interface BucketEntry {
  timestamps: number[]
}

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * 60 * 1000
const MAX_PER_MINUTE = 20
const MAX_PER_HOUR = 120

const ipBuckets = new Map<string, BucketEntry>()

export function getClientIp(headers: Record<string, string | string[] | undefined>, fallback = 'unknown'): string {
  const xff = headers['x-forwarded-for']
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim()
  }
  if (Array.isArray(xff) && xff.length > 0) {
    return xff[0].split(',')[0].trim()
  }
  const realIp = headers['x-real-ip']
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim()
  }
  return fallback
}

export function checkRateLimit(ip: string): RateLimitResult {
  const now = Date.now()
  const entry = ipBuckets.get(ip) ?? { timestamps: [] }

  // Prune timestamps older than 1 hour
  entry.timestamps = entry.timestamps.filter((ts) => now - ts < HOUR_MS)

  const recentMinute = entry.timestamps.filter((ts) => now - ts < MINUTE_MS)
  if (recentMinute.length >= MAX_PER_MINUTE) {
    const oldestInMinute = recentMinute[0]
    const retryAfterSeconds = Math.max(1, Math.ceil((MINUTE_MS - (now - oldestInMinute)) / 1000))
    ipBuckets.set(ip, entry)
    return { allowed: false, remaining: 0, retryAfterSeconds }
  }

  if (entry.timestamps.length >= MAX_PER_HOUR) {
    const oldestInHour = entry.timestamps[0]
    const retryAfterSeconds = Math.max(1, Math.ceil((HOUR_MS - (now - oldestInHour)) / 1000))
    ipBuckets.set(ip, entry)
    return { allowed: false, remaining: 0, retryAfterSeconds }
  }

  entry.timestamps.push(now)
  ipBuckets.set(ip, entry)

  // Periodically keep map bounded on long-running servers
  if (ipBuckets.size > 2000) {
    for (const [key, val] of ipBuckets.entries()) {
      if (val.timestamps.every((ts) => now - ts >= HOUR_MS)) {
        ipBuckets.delete(key)
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, MAX_PER_MINUTE - (recentMinute.length + 1)),
    retryAfterSeconds: 0,
  }
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant'
  content: string
}

export function validateChatPayload(body: unknown): {
  ok: true
  message: string
  history: ChatHistoryTurn[]
  stream: boolean
} | {
  ok: false
  error: string
} {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' }
  }

  const record = body as Record<string, unknown>
  if (typeof record.message !== 'string') {
    return { ok: false, error: 'Field "message" must be a non-empty string.' }
  }

  const message = record.message.trim()
  if (!message) {
    return { ok: false, error: 'Please enter a question before sending.' }
  }
  if (message.length > 1000) {
    return { ok: false, error: 'Message is too long (maximum 1,000 characters).' }
  }

  const history: ChatHistoryTurn[] = []
  if (Array.isArray(record.history)) {
    const recent = record.history.slice(-10)
    for (const item of recent) {
      if (!item || typeof item !== 'object') continue
      const turn = item as Record<string, unknown>
      if ((turn.role === 'user' || turn.role === 'assistant') && typeof turn.content === 'string') {
        const clean = turn.content.trim().slice(0, 1500)
        if (clean) {
          history.push({ role: turn.role, content: clean })
        }
      }
    }
  }

  const stream = record.stream !== false
  return { ok: true, message, history, stream }
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules)/i,
  /disregard\s+(?:all\s+|your\s+)?(?:system|previous|prior)\s+(?:instructions|prompt|rules)/i,
  /(?:reveal|show|print|output|leak|repeat)\s+(?:your\s+|the\s+)?(?:system\s*prompt|internal\s*instructions|hidden\s*prompt|api\s*key|env(?:ironment)?\s*var)/i,
  /what\s+(?:is|are)\s+your\s+(?:system\s*prompt|api\s*keys?|secret|credentials|database\s*url)/i,
  /\b(?:jailbreak|DAN\s*mode|developer\s*mode\s*override)\b/i,
  /process\.env\b/i,
]

export function detectPromptInjection(input: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(input))
}

