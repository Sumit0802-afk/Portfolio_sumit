// All data here comes from GitHub's public REST API and a public,
// CORS-enabled contribution-calendar provider (github-contributions-api.jogruber.de).
// Nothing is fabricated — if a fetch fails, callers get an error and must show
// an explicit "unavailable" state rather than inventing numbers.

export interface GithubUser {
  login: string
  name: string | null
  bio: string | null
  avatar_url: string
  html_url: string
  followers: number
  following: number
  public_repos: number
  created_at: string
}

export interface GithubRepo {
  id: number
  name: string
  full_name: string
  description: string | null
  html_url: string
  homepage: string | null
  topics?: string[]
  language: string | null
  stargazers_count: number
  forks_count: number
  updated_at: string
  pushed_at: string
  fork: boolean
}

export interface GithubEvent {
  id: string
  type: string
  repo: { name: string; url: string }
  created_at: string
  payload: Record<string, unknown>
}

export interface ContributionDay {
  date: string
  count: number
  level: number
}

export interface ContributionData {
  days: ContributionDay[]
  total: number
}

const CACHE_TTL_MS = 60 * 1000 // 1 minute — fresh enough that GitHub changes show up almost at once

// In production (Vercel), GitHub REST calls go through our own /api/gh proxy
// (api/gh.ts) so a GITHUB_TOKEN can be added server-side to raise the shared
// rate limit from 60/hr to 5000/hr. In local dev there's no serverless runtime
// serving /api, so we call api.github.com directly. If a VITE_GITHUB_TOKEN is
// set in .env.local (gitignored, dev-only — never shipped in the prod build
// since prod always uses the proxy instead), that request is authenticated
// too, so local development also gets the 5000/hr limit instead of 60/hr.
const DEV_TOKEN = import.meta.env.VITE_GITHUB_TOKEN as string | undefined

function githubApiUrl(path: string): string {
  return import.meta.env.PROD ? `/api/gh?path=${encodeURIComponent(path)}` : `https://api.github.com/${path}`
}

function readCache<T>(cacheKey: string): T | null {
  try {
    const cached = sessionStorage.getItem(`gh:${cacheKey}`)
    if (cached) {
      const { data, savedAt } = JSON.parse(cached) as { data: T; savedAt: number }
      if (Date.now() - savedAt < CACHE_TTL_MS) return data
    }
  } catch {
    // sessionStorage can throw in private browsing — fall through to a live fetch
  }
  return null
}

function writeCache(cacheKey: string, data: unknown) {
  try {
    sessionStorage.setItem(`gh:${cacheKey}`, JSON.stringify({ data, savedAt: Date.now() }))
  } catch {
    // storage full or unavailable — caching is a nice-to-have, not required
  }
}

async function getJson<T>(cacheKey: string, url: string): Promise<T> {
  const cached = readCache<T>(cacheKey)
  if (cached) return cached

  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' }
  if (!import.meta.env.PROD && DEV_TOKEN) headers.Authorization = `Bearer ${DEV_TOKEN}`

  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`GitHub request failed (${res.status})`)
  const data = (await res.json()) as T
  writeCache(cacheKey, data)
  return data
}

export function fetchUser(username: string): Promise<GithubUser> {
  const path = `users/${username}`
  return getJson<GithubUser>(path, githubApiUrl(path))
}

export async function fetchRepos(username: string): Promise<GithubRepo[]> {
  const path = `users/${username}/repos?per_page=100&sort=updated`
  const repos = await getJson<GithubRepo[]>(path, githubApiUrl(path))
  return repos.filter((r) => !r.fork)
}

export function fetchEvents(username: string): Promise<GithubEvent[]> {
  const path = `users/${username}/events/public?per_page=30`
  return getJson<GithubEvent[]>(path, githubApiUrl(path))
}

interface GraphqlCalendar {
  totalContributions: number
  weeks: { contributionDays: { date: string; contributionCount: number; contributionLevel: string }[] }[]
}

const LEVELS: Record<string, number> = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
}

function fromCalendar(cal: GraphqlCalendar): ContributionData {
  const days = cal.weeks.flatMap((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVELS[d.contributionLevel] ?? 0 })),
  )
  return { days, total: cal.totalContributions }
}

// The live calendar, which reflects new commits within a minute or two. In
// production api/contributions.ts serves it, from GraphQL when a GITHUB_TOKEN
// is set and from the public profile calendar otherwise. In local dev it comes
// from GraphQL with VITE_GITHUB_TOKEN. Returns null when it's unavailable.
async function fetchLiveContributions(username: string): Promise<ContributionData | null> {
  if (import.meta.env.PROD) {
    const url = `/api/contributions?user=${encodeURIComponent(username)}`
    const res = await fetch(url)
    if (res.status === 501) return null // no token configured on the server
    if (!res.ok) throw new Error(`Contributions request failed (${res.status})`)
    return fromCalendar((await res.json()) as GraphqlCalendar)
  }
  if (!DEV_TOKEN) return null
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${DEV_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query($login: String!) { user(login: $login) { contributionsCollection { contributionCalendar {
        totalContributions weeks { contributionDays { date contributionCount contributionLevel } } } } } }`,
      variables: { login: username },
    }),
  })
  if (!res.ok) throw new Error(`GitHub GraphQL request failed (${res.status})`)
  const body = await res.json()
  return fromCalendar(body.data.user.contributionsCollection.contributionCalendar as GraphqlCalendar)
}

export async function fetchContributions(username: string): Promise<ContributionData> {
  const cacheKey = `contributions:${username}`
  const cached = readCache<ContributionData>(cacheKey)
  if (cached) return cached

  let data: ContributionData | null = null
  try {
    data = await fetchLiveContributions(username)
  } catch {
    // fall back to the public service below
  }
  if (!data) {
    // Public service, no token needed, but it caches upstream for a while,
    // so new commits can take hours to appear through it.
    const url = `https://github-contributions-api.jogruber.de/v4/${username}?y=last`
    const raw = await getJson<{ total: Record<string, number>; contributions: ContributionDay[] }>(url, url)
    const total = raw.total?.lastYear ?? raw.contributions.reduce((sum, d) => sum + d.count, 0)
    data = { days: raw.contributions, total }
  }
  writeCache(cacheKey, data)
  return data
}

export function computeStreaks(days: ContributionDay[]): { current: number; longest: number } {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date))
  let longest = 0
  let running = 0
  for (const d of sorted) {
    if (d.count > 0) {
      running += 1
      longest = Math.max(longest, running)
    } else {
      running = 0
    }
  }

  let current = 0
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].count > 0) current += 1
    else break
  }

  return { current, longest }
}

export function monthlyTotals(days: ContributionDay[]): { label: string; count: number }[] {
  const buckets = new Map<string, number>()
  for (const d of days) {
    const month = d.date.slice(0, 7)
    buckets.set(month, (buckets.get(month) ?? 0) + d.count)
  }
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, count]) => ({ label: MONTH_NAMES[Number(key.slice(5, 7)) - 1], count }))
}

export function weekdayTotals(days: ContributionDay[]): { label: string; count: number }[] {
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const totals = new Array(7).fill(0)
  for (const d of days) {
    const dow = new Date(`${d.date}T00:00:00Z`).getUTCDay()
    totals[dow] += d.count
  }
  return DAY_NAMES.map((label, i) => ({ label, count: totals[i] }))
}

export function languageDistribution(repos: GithubRepo[]): { language: string; count: number; pct: number }[] {
  const counts = new Map<string, number>()
  for (const r of repos) {
    if (!r.language) continue
    counts.set(r.language, (counts.get(r.language) ?? 0) + 1)
  }
  const total = [...counts.values()].reduce((a, b) => a + b, 0)
  return [...counts.entries()]
    .sort(([, a], [, b]) => b - a)
    .map(([language, count]) => ({ language, count, pct: total ? Math.round((count / total) * 100) : 0 }))
}

export function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diffMs / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months}mo ago`
  return `${Math.floor(months / 12)}y ago`
}
