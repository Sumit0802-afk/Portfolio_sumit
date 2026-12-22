// Server-side validation for src/content/site.json. Every save and draft goes
// through this, so a broken or malicious payload can't be committed.

type Rule =
  | { t: 'str'; max?: number; min?: number; url?: boolean; slug?: boolean }
  | { t: 'nullableUrl' }
  | { t: 'bool' }
  | { t: 'enum'; values: string[] }
  | { t: 'arr'; of: Rule; max?: number; unique?: string }
  | { t: 'obj'; fields: Record<string, Rule>; optional?: string[] }

const str = (max = 300, extra: Partial<{ min: number; url: boolean; slug: boolean }> = {}): Rule => ({ t: 'str', max, ...extra })
const text = (max = 3000) => str(max)
const url = (max = 500) => str(max, { url: true })
const arr = (of: Rule, max = 200, unique?: string): Rule => ({ t: 'arr', of, max, unique })
const obj = (fields: Record<string, Rule>, optional: string[] = []): Rule => ({ t: 'obj', fields, optional })

const header = obj({ eyebrow: str(), title: str(), description: text(600) })
const timeline = obj({ period: str(), title: str(), place: str(), detail: text(1500) })
const iconCard = obj({ title: str(), desc: text(600), icon: str(40) })

const SCHEMA: Rule = obj({
  settings: obj({
    siteTitle: str(120, { min: 1 }),
    siteDescription: text(320),
    shareDescription: text(320),
    siteUrl: url(),
    ogImage: url(),
    jobTitle: str(),
    logoLetter: str(3, { min: 1 }),
    greeting: str(80),
  }),
  sections: obj({
    home: arr(obj({ id: { t: 'enum', values: ['work', 'whatIDo', 'github', 'toolkit', 'about', 'exploring', 'contact'] }, visible: { t: 'bool' } }), 7, 'id'),
    nav: arr(obj({ id: { t: 'enum', values: ['work', 'infra', 'github', 'about', 'resume'] }, label: str(40, { min: 1 }), visible: { t: 'bool' } }), 5, 'id'),
  }),
  profile: obj({
    name: str(120, { min: 1 }),
    role: str(),
    headline: str(400),
    location: str(),
    university: str(),
    graduation: str(40),
    email: str(200),
    whatsapp: url(),
    github: url(),
    linkedin: url(),
    instagram: url(),
  }),
  hero: obj({
    headline: str(),
    headlineEmphasis: str(),
    subtitle: text(600),
    primaryButton: str(60),
    secondaryButton: str(60),
    tags: arr(str(60), 8),
  }),
  home: obj({
    workEyebrow: str(),
    workTitle: str(),
    whatIDoEyebrow: str(),
    whatIDoTitle: str(),
    whatIDo: arr(iconCard, 12),
    toolkitEyebrow: str(),
    toolkitTitle: str(),
    exploringEyebrow: str(),
    exploringTitle: str(),
    exploring: arr(iconCard, 12),
    ctaBadge: str(),
    ctaTitle: str(),
    ctaTitleEmphasis: str(),
    ctaTitleEnd: str(),
    ctaText: text(600),
    ctaButton: str(60),
  }),
  about: obj({
    eyebrow: str(),
    title: str(),
    paragraphs: arr(text(3000), 12),
    interestsTitle: str(),
    interests: arr(str(), 20),
    portrait: url(),
    showSignature: { t: 'bool' },
  }),
  pages: obj({
    work: header,
    infra: header,
    notes: obj({ eyebrow: str(), title: str(), description: text(600), emptyTitle: str(), emptyText: text(600) }),
    github: header,
    resume: obj({ eyebrow: str() }),
  }),
  contact: obj({
    subtitle: text(600),
    formEyebrow: str(),
    formTitle: str(),
    formText: text(600),
    otherEyebrow: str(),
    otherText: text(600),
    projectTypes: arr(str(80, { min: 1 }), 20),
    whatsappDisplay: str(60),
    instagramDisplay: str(60),
  }),
  linkedinSkills: arr(str(80, { min: 1 }), 100),
  experience: arr(timeline, 50),
  timeline: arr(timeline, 50),
  certifications: arr(obj({ name: str(300, { min: 1 }), issuer: str(), url: url() }), 100),
  projects: arr(
    obj(
      {
        slug: str(80, { min: 1, slug: true }),
        name: str(200, { min: 1 }),
        tagline: str(),
        description: text(),
        features: arr(str(400), 30),
        stack: arr(str(60), 40),
        repo: url(),
        demo: { t: 'nullableUrl' },
        status: { t: 'enum', values: ['operational', 'prototype', 'concept'] },
        image: url(),
        category: str(),
      },
      [],
    ),
    60,
    'slug',
  ),
  skillGroups: arr(obj({ category: str(100, { min: 1 }), items: arr(str(60, { min: 1 }), 80) }), 30),
  notes: arr(
    obj({ slug: str(80, { min: 1, slug: true }), title: str(200, { min: 1 }), category: str(), readTime: str(40), summary: text(600), body: arr(text(8000), 100) }),
    200,
    'slug',
  ),
  resume: obj({ pdf: url(), downloadName: str(120, { min: 1 }) }),
  footer: obj({ tagline: str() }),
  chatbot: obj({ welcome: text(600), suggestedQuestions: arr(str(200, { min: 1 }), 10) }),
})

// Links may be absolute http(s), mailto:, or site-relative paths. Empty is allowed.
const SAFE_URL = /^(https?:\/\/[^\s]+|mailto:[^\s]+|\/[^\s]*)?$/i
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const label = (path: string) => path || 'content'

function check(rule: Rule, value: unknown, path: string): string | null {
  switch (rule.t) {
    case 'str': {
      if (typeof value !== 'string') return `${label(path)} must be text.`
      if (rule.min && value.trim().length < rule.min) return `${label(path)} can't be empty.`
      if (rule.max && value.length > rule.max) return `${label(path)} is too long (max ${rule.max} characters).`
      if (rule.url && !SAFE_URL.test(value.trim())) return `${label(path)} must be a full https:// link or a /path.`
      if (rule.slug && !SLUG.test(value)) return `${label(path)} must use only lowercase letters, numbers and dashes.`
      return null
    }
    case 'nullableUrl':
      if (value === null) return null
      return check({ t: 'str', max: 500, url: true }, value, path)
    case 'bool':
      return typeof value === 'boolean' ? null : `${label(path)} must be true or false.`
    case 'enum':
      return typeof value === 'string' && rule.values.includes(value) ? null : `${label(path)} has an invalid value.`
    case 'arr': {
      if (!Array.isArray(value)) return `${label(path)} must be a list.`
      if (rule.max && value.length > rule.max) return `${label(path)} has too many items (max ${rule.max}).`
      const seen = new Set<unknown>()
      for (let i = 0; i < value.length; i++) {
        const err = check(rule.of, value[i], `${path}[${i + 1}]`)
        if (err) return err
        if (rule.unique) {
          const key = (value[i] as Record<string, unknown>)[rule.unique]
          if (seen.has(key)) return `${label(path)}: two items share the ${rule.unique} "${String(key)}".`
          seen.add(key)
        }
      }
      return null
    }
    case 'obj': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return `${label(path)} must be an object.`
      const v = value as Record<string, unknown>
      for (const [k, r] of Object.entries(rule.fields)) {
        if (!(k in v)) {
          if (rule.optional?.includes(k)) continue
          return `${path ? `${path}.` : ''}${k} is missing.`
        }
        const err = check(r, v[k], path ? `${path}.${k}` : k)
        if (err) return err
      }
      return null
    }
  }
}

/** Returns null when valid, otherwise a readable error naming the field. */
export function validateSiteContent(content: unknown): string | null {
  return check(SCHEMA, content, '')
}

/** Keeps only known keys so stray fields never reach the repo. */
export function pickKnown(rule: Rule, value: unknown): unknown {
  if (rule.t === 'obj' && value && typeof value === 'object' && !Array.isArray(value)) {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(rule.fields)) {
      if (k in (value as Record<string, unknown>)) out[k] = pickKnown(rule.fields[k], (value as Record<string, unknown>)[k])
    }
    return out
  }
  if (rule.t === 'arr' && Array.isArray(value)) return value.map((v) => pickKnown(rule.of, v))
  return value
}

export function cleanSiteContent(content: unknown): unknown {
  return pickKnown(SCHEMA, content)
}
