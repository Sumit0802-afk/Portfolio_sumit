// Shape of src/content/site.json — the single source for every piece of
// editable text, link and list on the site. The /admin page edits this file
// and commits it to GitHub; Vercel then redeploys with the new content.

export type ProjectStatus = 'operational' | 'prototype' | 'concept'

export interface Project {
  slug: string
  name: string
  tagline: string
  description: string
  features: string[]
  stack: string[]
  repo: string
  demo: string | null
  status: ProjectStatus
  image: string
  category: string
  // Set on projects built from a GitHub repo that isn't listed in site.json;
  // they have no detail page, so cards link out to the live site or repo instead.
  auto?: boolean
  // Last push to the repo, filled in live from GitHub.
  updatedAt?: string
}

export interface TimelineEntry {
  period: string
  title: string
  place: string
  detail: string
}

export interface Certification {
  name: string
  issuer: string
  url: string
}

export interface SkillGroup {
  category: string
  items: string[]
}

export interface Note {
  slug: string
  title: string
  category: string
  readTime: string
  summary: string
  body: string[]
}

export interface IconCard {
  title: string
  desc: string
  icon: string
}

export interface PageHeader {
  eyebrow: string
  title: string
  description: string
}

export type HomeSectionId = 'work' | 'whatIDo' | 'github' | 'toolkit' | 'about' | 'exploring' | 'contact'
export type NavItemId = 'work' | 'infra' | 'github' | 'about' | 'resume'

export interface SiteContent {
  settings: {
    siteTitle: string
    siteDescription: string
    shareDescription: string
    siteUrl: string
    ogImage: string
    jobTitle: string
    logoLetter: string
    greeting: string
  }
  sections: {
    home: { id: HomeSectionId; visible: boolean }[]
    nav: { id: NavItemId; label: string; visible: boolean }[]
  }
  pages: {
    work: PageHeader
    infra: PageHeader
    notes: PageHeader & { emptyTitle: string; emptyText: string }
    github: PageHeader
    resume: { eyebrow: string }
  }
  contact: {
    subtitle: string
    formEyebrow: string
    formTitle: string
    formText: string
    otherEyebrow: string
    otherText: string
    projectTypes: string[]
    whatsappDisplay: string
    instagramDisplay: string
  }
  profile: {
    name: string
    role: string
    headline: string
    location: string
    university: string
    graduation: string
    email: string
    whatsapp: string
    github: string
    linkedin: string
    instagram: string
  }
  hero: {
    headline: string
    headlineEmphasis: string
    subtitle: string
    primaryButton: string
    secondaryButton: string
    tags: string[]
  }
  home: {
    workEyebrow: string
    workTitle: string
    whatIDoEyebrow: string
    whatIDoTitle: string
    whatIDo: IconCard[]
    toolkitEyebrow: string
    toolkitTitle: string
    exploringEyebrow: string
    exploringTitle: string
    exploring: IconCard[]
    ctaBadge: string
    ctaTitle: string
    ctaTitleEmphasis: string
    ctaTitleEnd: string
    ctaText: string
    ctaButton: string
  }
  about: {
    eyebrow: string
    title: string
    paragraphs: string[]
    interestsTitle: string
    interests: string[]
    portrait: string
    showSignature: boolean
  }
  linkedinSkills: string[]
  experience: TimelineEntry[]
  timeline: TimelineEntry[]
  certifications: Certification[]
  projects: Project[]
  skillGroups: SkillGroup[]
  notes: Note[]
  resume: { pdf: string; downloadName: string }
  footer: { tagline: string }
  chatbot: { welcome: string; suggestedQuestions: string[] }
}
