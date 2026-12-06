import { useEffect, useState } from 'react'
import { projects, type Project } from '../data/projects.ts'
import { profile } from '../data/profile.ts'
import { fetchRepos, type GithubRepo } from './github.ts'

const REFRESH_MS = 60 * 1000

const normalize = (url: string) => url.toLowerCase().replace(/\/+$/, '')

/**
 * Normalizes an external project URL (adding https:// if omitted) and allows only http/https.
 */
export function normalizeExternalUrl(raw?: string | null): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) return null
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.href
  } catch {
    return null
  }
}

// Repos that should never show up as projects, by name (case-insensitive).
// Portfolio_sumit is this site itself; Sumit0802-afk is the GitHub profile README.
const HIDDEN_REPOS = new Set(['portfolio_sumit', 'sumit0802-afk'])

// "my_cool-repo" → "My Cool Repo"; names that already have capitals are kept.
function prettyName(name: string): string {
  if (/[A-Z]/.test(name)) return name.replace(/[-_]+/g, ' ')
  return name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function prettyTopic(topic: string): string {
  return topic.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function repoToProject(repo: GithubRepo): Project {
  const topics = repo.topics ?? []
  const stack = [...new Set([repo.language, ...topics.map(prettyTopic)].filter(Boolean) as string[])]
  return {
    slug: `gh-${repo.name.toLowerCase()}`,
    name: prettyName(repo.name),
    tagline: repo.description ?? '',
    description: repo.description ?? 'No description on GitHub yet.',
    features: [],
    stack,
    repo: normalizeExternalUrl(repo.html_url) ?? repo.html_url,
    demo: normalizeExternalUrl(repo.homepage),
    status: 'operational',
    // GitHub's social preview card. The first path segment only busts its
    // cache, so a fresh push gets a fresh image.
    image: `https://opengraph.githubassets.com/${Date.parse(repo.pushed_at)}/${repo.full_name}`,
    category: topics[0] ? prettyTopic(topics[0]) : repo.language ?? 'GitHub repo',
    auto: true,
    updatedAt: repo.pushed_at,
  }
}

// The curated projects from projects.ts, followed by every other public,
// non-fork GitHub repo (most recently pushed first). Re-checks GitHub every
// minute while the tab is visible so new repos appear without a redeploy.
// Curated projects keep their hand-written text but take their live site link
// and last-push time from GitHub. If GitHub can't be reached, the curated
// list still renders on its own.
export function useProjects(): Project[] {
  const [list, setList] = useState<Project[]>(projects)

  useEffect(() => {
    const username = profile.github.replace('https://github.com/', '').replace(/\/$/, '')
    const listed = new Set(projects.map((p) => normalize(p.repo)))
    let cancelled = false

    const load = () => {
      fetchRepos(username)
        .then((repos) => {
          if (cancelled) return
          const byUrl = new Map(repos.map((r) => [normalize(r.html_url), r]))
          const curated = projects.map((p) => {
            const r = byUrl.get(normalize(p.repo))
            return r ? { ...p, demo: normalizeExternalUrl(r.homepage) ?? p.demo, updatedAt: r.pushed_at } : p
          })
          const extra = repos
            .filter((r) => !listed.has(normalize(r.html_url)) && !HIDDEN_REPOS.has(r.name.toLowerCase()))
            .sort((a, b) => Date.parse(b.pushed_at) - Date.parse(a.pushed_at))
            .map(repoToProject)
          const next = [...curated, ...extra]
          // Skip the update when nothing changed, so the scroller and reveal
          // animations aren't rebuilt every minute.
          setList((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
        })
        .catch(() => {
          // Keep whatever we already had; the curated list never depends on this.
        })
    }

    load()
    const refresh = () => {
      if (document.visibilityState === 'visible') load()
    }
    const id = window.setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      cancelled = true
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  return list
}
