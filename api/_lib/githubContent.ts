// Reads and writes files in the site's own GitHub repo through the Contents
// API. Every write is a commit on the deploy branch, so Vercel rebuilds the
// site with it (about a minute) and the repo keeps the full edit history.

const API = 'https://api.github.com'

export interface RepoTarget {
  repo: string
  branch: string
  token: string
  // Which env var the token came from, shown in admin errors to help debugging.
  tokenSource: string
}

const env = (name: string) => (process.env[name] ?? '').trim().replace(/^["']|["']$/g, '')

export function resolveRepo(): RepoTarget | { error: string } {
  let token = env('GITHUB_CONTENT_TOKEN')
  let tokenSource = 'GITHUB_CONTENT_TOKEN'
  if (!token) {
    token = env('GITHUB_TOKEN')
    tokenSource = 'GITHUB_TOKEN (fallback: GITHUB_CONTENT_TOKEN is not set)'
  }
  const repo =
    env('GITHUB_REPO') ||
    (env('VERCEL_GIT_REPO_OWNER') && env('VERCEL_GIT_REPO_SLUG')
      ? `${env('VERCEL_GIT_REPO_OWNER')}/${env('VERCEL_GIT_REPO_SLUG')}`
      : '')
  const branch = env('GITHUB_BRANCH') || env('VERCEL_GIT_COMMIT_REF') || 'main'
  if (!token) return { error: 'GITHUB_CONTENT_TOKEN is not set in Vercel environment variables.' }
  if (!repo) return { error: 'GITHUB_REPO is not set (expected "owner/repo").' }
  return { repo, branch, token, tokenSource }
}

function headers(t: RepoTarget) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${t.token}`,
    'User-Agent': 'portfolio-admin',
    'X-GitHub-Api-Version': '2022-11-28',
  }
}

function contentsUrl(t: RepoTarget, path: string) {
  const clean = path.split('/').map(encodeURIComponent).join('/')
  return `${API}/repos/${t.repo}/contents/${clean}`
}

export class GithubError extends Error {
  constructor(
    public status: number,
    public githubMessage: string,
    public neededPermissions: string,
  ) {
    super(`GitHub ${status}: ${githubMessage}`)
  }
}

async function toError(res: Response): Promise<GithubError> {
  let message = res.statusText
  try {
    const data = (await res.json()) as { message?: string }
    if (data.message) message = data.message
  } catch {
    /* keep statusText */
  }
  return new GithubError(res.status, message, res.headers.get('x-accepted-github-permissions') ?? '')
}

export async function readFile(t: RepoTarget, path: string): Promise<{ text: string; sha: string } | null> {
  const res = await fetch(`${contentsUrl(t, path)}?ref=${encodeURIComponent(t.branch)}`, { headers: headers(t) })
  if (res.status === 404) return null
  if (!res.ok) throw await toError(res)
  const data = (await res.json()) as { content: string; sha: string; encoding: string }
  return { text: Buffer.from(data.content, 'base64').toString('utf8'), sha: data.sha }
}

export async function writeFile(
  t: RepoTarget,
  path: string,
  contentBase64: string,
  message: string,
  sha?: string,
): Promise<{ sha: string; commitUrl: string }> {
  const res = await fetch(contentsUrl(t, path), {
    method: 'PUT',
    headers: { ...headers(t), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: contentBase64, branch: t.branch, ...(sha ? { sha } : {}) }),
  })
  if (!res.ok) throw await toError(res)
  const data = (await res.json()) as { content: { sha: string }; commit: { html_url: string } }
  return { sha: data.content.sha, commitUrl: data.commit.html_url }
}
