import { fetchCalendar, type Calendar } from './githubCalendar.js'

// The live numbers the site shows in its GitHub section, as text for the
// chatbot: totals, streak, languages and the public repositories. Counted the
// same way as src/lib/github.ts, so the bot and the page agree.

interface Repo {
  name: string
  description: string | null
  html_url: string
  homepage: string | null
  language: string | null
  topics?: string[]
  stargazers_count: number
  pushed_at: string
  fork: boolean
}

interface User {
  public_repos: number
  followers: number
  following: number
  created_at: string
}

const TTL_MS = 5 * 60 * 1000
const RETRY_MS = 60 * 1000
const TIMEOUT_MS = 2500

let cache: { login: string; text: string | null; expiresAt: number } | null = null

async function getJson<T>(path: string): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'sumit-portfolio',
  }
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const res = await fetch(`https://api.github.com/${path}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`GitHub request failed (${res.status})`)
  return (await res.json()) as T
}

function withTimeout<T>(promise: Promise<T>): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((done) => setTimeout(() => done(null), TIMEOUT_MS)),
  ])
}

function longestStreak(calendar: Calendar): number {
  const days = calendar.weeks
    .flatMap((w) => w.contributionDays)
    .sort((a, b) => a.date.localeCompare(b.date))
  let longest = 0
  let running = 0
  for (const d of days) {
    running = d.contributionCount > 0 ? running + 1 : 0
    longest = Math.max(longest, running)
  }
  return longest
}

export function formatGithub(user: User, allRepos: Repo[], calendar: Calendar | null): string {
  const repos = allRepos.filter((r) => !r.fork)
  const languages = new Map<string, number>()
  for (const r of repos) {
    if (r.language) languages.set(r.language, (languages.get(r.language) ?? 0) + 1)
  }
  const stars = repos.reduce((sum, r) => sum + r.stargazers_count, 0)
  return [
    `Public repositories: ${user.public_repos}. Stars: ${stars}. Followers: ${user.followers}. Following: ${user.following}. On GitHub since ${user.created_at.slice(0, 10)}.`,
    calendar
      ? `Contributions in the last year: ${calendar.totalContributions}. Longest streak: ${longestStreak(calendar)} days.`
      : '',
    `Primary languages by number of repositories: ${[...languages]
      .sort(([, a], [, b]) => b - a)
      .map(([name, count]) => `${name} (${count})`)
      .join(', ')}.`,
    'Repositories (own, not forks), most recently updated first:',
    ...[...repos]
      .sort((a, b) => Date.parse(b.pushed_at) - Date.parse(a.pushed_at))
      .slice(0, 40)
      .map((r) =>
        [
          `- ${r.name}: ${r.description?.slice(0, 240) || 'no description'}`,
          r.language && `language ${r.language}`,
          r.topics?.length && `topics ${r.topics.join(', ')}`,
          r.homepage && `live site ${r.homepage}`,
          `code ${r.html_url}`,
          `last push ${r.pushed_at.slice(0, 10)}`,
        ]
          .filter(Boolean)
          .join('; '),
      ),
  ]
    .filter(Boolean)
    .join('\n')
}

/** Never throws and never holds an answer up for long: null when GitHub is unreachable. */
export async function getLiveGithub(login: string): Promise<string | null> {
  if (cache && cache.login === login && Date.now() < cache.expiresAt) return cache.text
  let text: string | null = null
  try {
    const user = encodeURIComponent(login)
    const [profile, repos, calendar] = await Promise.all([
      getJson<User>(`users/${user}`),
      getJson<Repo[]>(`users/${user}/repos?per_page=100&sort=updated`),
      withTimeout(fetchCalendar(login)),
    ])
    text = formatGithub(profile, repos, calendar)
  } catch (err) {
    console.warn('[api/chat] Live GitHub data unavailable:', (err as Error).message)
  }
  cache = { login, text, expiresAt: Date.now() + (text ? TTL_MS : RETRY_MS) }
  return text
}
