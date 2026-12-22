import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { extractLinks, extractText, getDocumentProxy } from 'unpdf'

import { chunkDocuments } from '../api/_lib/chunker.ts'

const ROOT = process.cwd()

// Reads the text and link targets of a PDF. Runs in plain Node, so Vercel's
// build gets the same clean text as a local run.
async function extractPdfText(pdfPath) {
  if (!existsSync(pdfPath)) return ''
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(pdfPath)))
  const { text } = await extractText(pdf, { mergePages: false })
  const { links } = await extractLinks(pdf)
  const body = text.join('\n\n').trim()
  const targets = [...new Set(links.flat())]
  return targets.length ? `${body}\n\nLinks in this PDF, in reading order:\n${targets.map((l) => `- ${l}`).join('\n')}` : body
}

async function main() {
  const profileMod = await import(pathToFileURL(resolve(ROOT, 'src/data/profile.ts')).href)
  const projectsMod = await import(pathToFileURL(resolve(ROOT, 'src/data/projects.ts')).href)
  const skillsMod = await import(pathToFileURL(resolve(ROOT, 'src/data/skills.ts')).href)

  const { profile, timeline, experience, certifications, linkedinSkills } = profileMod
  const { projects } = projectsMod
  const { skillGroups } = skillsMod
  // Everything editable from /admin lives in site.json; read it for the bio,
  // home cards, contact details and resume path so the chatbot stays in sync.
  const site = JSON.parse(readFileSync(resolve(ROOT, 'src/content/site.json'), 'utf8'))

  const documents = []

  // 1. Profile & Overview
  documents.push({
    id: 'profile-overview',
    title: `${profile.name} — Overview & Bio`,
    section: 'About',
    source: 'src/data/profile.ts & AboutIntro.tsx',
    url: '/about',
    content: [
      `Name: ${profile.name}`,
      `Role / Degree: ${profile.role} at ${profile.university} (Expected Graduation: ${profile.graduation}).`,
      `Headline: ${profile.headline}.`,
      `Location: ${profile.location}.`,
      `Job title on the site: ${site.settings.jobTitle}.`,
      `Site title and description: ${site.settings.siteTitle}. ${site.settings.siteDescription}`,
      `Share description: ${site.settings.shareDescription}`,
      `Home page intro: ${site.hero.headline} ${site.hero.headlineEmphasis} ${site.hero.subtitle}`,
      `Home page tags: ${site.hero.tags.join(', ')}.`,
      `Footer tagline: ${site.footer.tagline}`,
      `Bio: ${site.about.paragraphs.join(' ')}`,
      `Technical interests: ${site.about.interests.join('; ')}.`,
      `Core Focus Pillars (What I Do):`,
      ...site.home.whatIDo.map((c) => `- ${c.title}: ${c.desc}`),
      `Currently Exploring:`,
      ...site.home.exploring.map((c) => `- ${c.title}: ${c.desc}`),
    ].join('\n'),
  })

  // 2. Education Timeline
  documents.push({
    id: 'education-timeline',
    title: 'Education & Academic Background',
    section: 'Education',
    source: 'src/data/profile.ts',
    url: '/about',
    content: timeline
      .map((t) => `${t.title} at ${t.place} (${t.period}). ${t.detail}`)
      .join('\n\n'),
  })

  // 3. Experience & Leadership
  documents.push({
    id: 'experience-leadership',
    title: 'Experience & Leadership Roles',
    section: 'Experience',
    source: 'src/data/profile.ts',
    url: '/about',
    content: [
      `Student Leadership & Community Experience (${experience.length} roles, newest first):`,
      ...experience.map((e) => `- ${e.title} at ${e.place} (${e.period}): ${e.detail}`),
      '',
      'Note on industry/internship experience: Sumit lists student community leadership roles at Team Next Nexus (TNN), VIT-AP University, freelance/commissioned client and personal production web projects (such as NEXORA, FALCON, and Mohit Gupta Photography Portfolio), and the Deloitte Australia Data Analytics Job Simulation on Forage. No formal corporate internship is listed in his portfolio.',
    ].join('\n'),
  })

  // 4. Projects: a list first, so "all projects" and "how many" have one exact
  // answer, then one document per curated project.
  documents.push({
    id: 'projects-list',
    title: 'All Projects',
    section: 'Projects',
    source: 'src/data/projects.ts',
    url: '/work',
    content: [
      `Sumit has ${projects.length} featured projects:`,
      ...projects.map((p, i) => `${i + 1}. ${p.name} (${p.category}): ${p.tagline}`),
    ].join('\n'),
  })

  for (const p of projects) {
    documents.push({
      id: `project-${p.slug}`,
      title: p.name,
      section: 'Projects',
      source: 'src/data/projects.ts',
      url: `/work/${p.slug}`,
      content: [
        `Project Name: ${p.name}`,
        `Tagline: ${p.tagline}`,
        `Category: ${p.category} | Status: ${p.status}`,
        `Description: ${p.description}`,
        `Key Features:\n${p.features.map((f) => `- ${f}`).join('\n')}`,
        `Tech Stack: ${p.stack.join(', ')}`,
        `GitHub Repository: ${p.repo}`,
        p.demo ? `Live Demo URL: ${p.demo}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    })
  }

  // 5. Technical Skills & Design Toolkit
  documents.push({
    id: 'skills-technical',
    title: 'Technical Skills & Programming Languages',
    section: 'Technical Toolkit',
    source: 'src/data/skills.ts',
    url: '/infra',
    content: [
      ...skillGroups.map((g) => `${g.category} (${g.items.length}): ${g.items.join(', ')}.`),
      `Additional Graphic & Creative Skills: ${linkedinSkills.join(', ')}.`,
    ].join('\n'),
  })

  // 6. Certifications
  documents.push({
    id: 'certifications',
    title: 'Verified Certifications & Courses',
    section: 'Certifications',
    source: 'src/data/profile.ts',
    url: '/about',
    content: [
      `Certifications earned by Sumit Bhamu, as listed on the website (${certifications.length} in total):`,
      ...certifications.map((c) => `- ${c.name} — Issued by ${c.issuer} (${c.url})`),
    ].join('\n'),
  })

  // 7. Contact & Availability
  documents.push({
    id: 'contact-info',
    title: 'Contact Information & Collaboration',
    section: 'Contact',
    source: 'src/data/profile.ts & src/pages/Contact.tsx',
    url: '/contact',
    content: [
      `${site.home.ctaBadge}. ${site.home.ctaText}`,
      `Sumit can be contacted about: ${site.contact.projectTypes.join(', ')}.`,
      `Contact form: ${site.contact.subtitle} ${site.contact.formText}`,
      `Email: ${profile.email}`,
      `WhatsApp: ${site.contact.whatsappDisplay} (${profile.whatsapp})`,
      `GitHub: ${profile.github}`,
      `LinkedIn: ${profile.linkedin}`,
      `Instagram: ${site.contact.instagramDisplay} (${profile.instagram})`,
      `Design Portfolio: https://nexus-sumit.vercel.app`,
      `Portfolio Contact Page: /contact (on ${site.settings.siteUrl})`,
      `Resume PDF Download: ${site.resume.pdf.split('?')[0]} (and /resume page)`,
    ].join('\n'),
  })

  // Pages of the site, so the bot can say where something is and what it shows.
  const { pages } = site
  documents.push({
    id: 'site-pages',
    title: 'Pages on this website',
    section: 'Website',
    source: 'src/content/site.json',
    url: '/',
    content: [
      `- Work (/work): ${pages.work.title}. ${pages.work.description}`,
      `- Tech stack (/infra): ${pages.infra.title}. ${pages.infra.description}`,
      `- GitHub section on the home page (/): ${pages.github.title} ${pages.github.description}`,
      `- About (/about): ${site.about.title}.`,
      `- Resume (/resume): view or download the resume PDF.`,
      `- Contact (/contact): contact form, email and social links.`,
      `- Notes (/notes): ${pages.notes.title}. ${pages.notes.description} ${
        site.notes.length ? `${site.notes.length} published.` : `${pages.notes.emptyTitle}. ${pages.notes.emptyText}`
      }`,
    ].join('\n'),
  })

  for (const n of site.notes) {
    documents.push({
      id: `note-${n.slug}`,
      title: n.title,
      section: 'Notes',
      source: 'src/content/site.json',
      url: `/notes/${n.slug}`,
      content: Object.entries(n)
        .filter(([key]) => key !== 'slug')
        .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join('\n') : value}`)
        .join('\n'),
    })
  }

  // 8. Resume PDF Extraction
  const resumeRel = site.resume.pdf.split('?')[0].replace(/^\/+/, '')
  const resumePdfPath = resolve(ROOT, 'public', resumeRel)
  const resumeText = await extractPdfText(resumePdfPath)
  if (resumeText) {
    documents.push({
      id: 'resume-pdf',
      title: 'Sumit Bhamu Resume (PDF)',
      section: 'Resume',
      source: `public/${resumeRel}`,
      url: '/resume',
      content: resumeText,
    })
  }

  // 9. Optional additional docs in knowledge/ directory (.md, .txt, .pdf)
  const knowledgeDir = resolve(ROOT, 'knowledge')
  if (existsSync(knowledgeDir)) {
    for (const file of readdirSync(knowledgeDir)) {
      const fullPath = resolve(knowledgeDir, file)
      const ext = extname(file).toLowerCase()
      if (file.toLowerCase() === 'readme.md') continue

      let text = ''
      if (ext === '.md' || ext === '.txt') {
        text = readFileSync(fullPath, 'utf8').trim()
      } else if (ext === '.pdf') {
        text = await extractPdfText(fullPath)
      }
      if (!text) continue

      const slug = basename(file, ext).toLowerCase().replace(/[^a-z0-9]+/g, '-')
      documents.push({
        id: `doc-${slug}`,
        title: basename(file, ext),
        section: 'Documentation',
        source: `knowledge/${file}`,
        url: '/',
        content: text,
      })
    }
  }

  const chunks = chunkDocuments(documents, { maxChars: 680, overlapChars: 120 })

  mkdirSync(resolve(ROOT, 'data'), { recursive: true })
  const outputPath = resolve(ROOT, 'data/portfolio-knowledge.json')
  writeFileSync(
    outputPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        portfolioUrl: site.settings.siteUrl,
        documentCount: documents.length,
        chunkCount: chunks.length,
        chunks,
      },
      null,
      2,
    ),
  )

  // Also emit a static TypeScript fallback so Vercel's serverless bundler
  // always includes the verified portfolio chunks without relying on filesystem tracing.
  const fallbackTsPath = resolve(ROOT, 'api/_lib/knowledgeFallback.ts')
  writeFileSync(
    fallbackTsPath,
    `import type { DocumentInput, KnowledgeChunk } from './chunker.js'\n\n// Generated by scripts/extract-knowledge.mjs. Do not edit by hand.\n\nexport const GITHUB_LOGIN = ${JSON.stringify(profile.github.replace(/\/+$/, '').split('/').pop())}\n\n// Every document in full: what the chatbot answers from.\nexport const PORTFOLIO_DOCUMENTS: DocumentInput[] = ${JSON.stringify(documents, null, 2)}\n\n// The same text in small pieces, for vector search when it outgrows one prompt.\nexport const BUNDLED_KNOWLEDGE_CHUNKS: KnowledgeChunk[] = ${JSON.stringify(chunks, null, 2)}\n`,
  )

  console.log(`Extracted ${documents.length} documents -> ${chunks.length} chunks into data/portfolio-knowledge.json and api/_lib/knowledgeFallback.ts`)
}

main().catch((err) => {
  console.error('Failed to extract portfolio knowledge:', err)
  process.exit(1)
})

