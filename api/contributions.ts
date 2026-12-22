// Vercel serverless function: the contribution calendar, fresh from GitHub, so
// new commits show up within a minute or two.
//
// With a GITHUB_TOKEN env var (the same one api/gh.ts uses) it asks GitHub's
// GraphQL API. Without one, or if that fails, it reads the public calendar on
// the user's GitHub profile page instead, which needs no token. Only if both
// fail does it answer 501, and the site falls back to the public
// (slower-updating) contributions service.

import { fetchCalendar, type Calendar } from './_lib/githubCalendar.js'

export default async function handler(req: { query: Record<string, string | string[]> }, res: {
  status: (code: number) => typeof res
  setHeader: (name: string, value: string) => typeof res
  send: (body: string) => void
}) {
  const login = req.query.user
  const json = (code: number, body: unknown, cache = 'no-store') =>
    res.status(code).setHeader('Content-Type', 'application/json').setHeader('Cache-Control', cache).send(JSON.stringify(body))

  if (!login || Array.isArray(login)) return json(400, { error: 'Missing "user" query param' })

  let calendar: Calendar | null = null
  try {
    calendar = await fetchCalendar(login)
  } catch {
    // network trouble: answer 501 below so the site uses its own fallback
  }
  if (!calendar) return json(501, { error: 'Contribution calendar unavailable' })

  json(200, calendar, 's-maxage=60, stale-while-revalidate=120')
}
