// The contribution calendar, shared by api/contributions.ts (the GitHub section)
// and the chatbot, so both report the same numbers.

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`

export interface Calendar {
  totalContributions: number
  weeks: { contributionDays: { date: string; contributionCount: number; contributionLevel: string }[] }[]
}

const LEVEL_NAMES = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE']

async function fromGraphql(login: string, token: string): Promise<Calendar | null> {
  const ghRes = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'sumit-portfolio',
    },
    body: JSON.stringify({ query: QUERY, variables: { login } }),
  })
  if (!ghRes.ok) return null
  const body = await ghRes.json()
  return body.errors ? null : body.data.user.contributionsCollection.contributionCalendar
}

// The calendar GitHub renders on the profile page: one <td> per day with its
// date and level, and a <tool-tip> per day reading "4 contributions on ...".
async function fromProfilePage(login: string): Promise<Calendar | null> {
  const ghRes = await fetch(`https://github.com/users/${encodeURIComponent(login)}/contributions`, {
    headers: { 'User-Agent': 'sumit-portfolio' },
  })
  if (!ghRes.ok) return null
  const html = await ghRes.text()

  const counts = new Map<string, number>()
  for (const [, id, text] of html.matchAll(/<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const n = text.trim().match(/^([\d,]+) contributions?\b/)
    counts.set(id, n ? Number(n[1].replace(/,/g, '')) : 0)
  }

  const days: Calendar['weeks'][number]['contributionDays'] = []
  for (const [tag] of html.matchAll(/<td\b[^>]*\bContributionCalendar-day\b[^>]*>/g)) {
    const date = tag.match(/\bdata-date="(\d{4}-\d{2}-\d{2})"/)?.[1]
    const id = tag.match(/\bid="([^"]+)"/)?.[1]
    const level = Number(tag.match(/\bdata-level="(\d)"/)?.[1] ?? 0)
    if (!date) continue
    days.push({ date, contributionCount: (id && counts.get(id)) || 0, contributionLevel: LEVEL_NAMES[level] ?? 'NONE' })
  }
  if (days.length === 0) return null
  days.sort((a, b) => a.date.localeCompare(b.date))

  const total = html.match(/id="js-contribution-activity-description"[^>]*>\s*([\d,]+)\s+contributions?/)?.[1]
  return {
    totalContributions: total ? Number(total.replace(/,/g, '')) : days.reduce((sum, d) => sum + d.contributionCount, 0),
    weeks: [{ contributionDays: days }],
  }
}

// With a GITHUB_TOKEN env var this asks GraphQL; without one, or if that fails,
// it reads the public profile page. Null when neither works.
export async function fetchCalendar(login: string): Promise<Calendar | null> {
  const token = process.env.GITHUB_TOKEN
  const calendar = token ? await fromGraphql(login, token) : null
  return calendar ?? fromProfilePage(login)
}
