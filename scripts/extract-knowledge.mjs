import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { inflateSync } from 'node:zlib'

import { chunkDocuments } from '../api/_lib/chunker.ts'

const ROOT = process.cwd()

function extractPdfViaPython(pdfPath) {
  try {
    const out = execFileSync(
      'python',
      [
        '-c',
        `import sys, pypdf; r = pypdf.PdfReader(sys.argv[1]); print("\\n\\n".join((p.extract_text() or "") for p in r.pages))`,
        pdfPath,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    return out.trim()
  } catch {
    return null
  }
}

// Pure Node.js PDF text fallback if Python/pypdf is unavailable.
function extractPdfPureNode(pdfPath) {
  const buf = readFileSync(pdfPath)
  const raw = buf.toString('latin1')
  const texts = []
  const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g
  let match

  while ((match = streamRegex.exec(raw)) !== null) {
    let streamText = match[1]
    try {
      const inflated = inflateSync(Buffer.from(streamText, 'latin1'))
      streamText = inflated.toString('latin1')
    } catch {
      // Uncompressed stream or non-deflate stream
    }

    const tjMatches = streamText.match(/\(([^()]*)\)\s*Tj/g) ?? []
    for (const tj of tjMatches) {
      const inner = tj.slice(1, tj.lastIndexOf(')'))
      texts.push(inner.replace(/\\([()\\])/g, '$1'))
    }
    const tjArrays = streamText.match(/\[(.*?)\]\s*TJ/g) ?? []
    for (const arr of tjArrays) {
      const parts = arr.match(/\(([^()]*)\)/g) ?? []
      texts.push(parts.map((p) => p.slice(1, -1).replace(/\\([()\\])/g, '$1')).join(''))
    }
  }

  return texts.join(' ').replace(/\s+/g, ' ').trim()
}

function extractPdfText(pdfPath) {
  if (!existsSync(pdfPath)) return ''
  return extractPdfViaPython(pdfPath) || extractPdfPureNode(pdfPath)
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
      'Student Leadership & Community Experience:',
      ...experience.map((e) => `- ${e.title} at ${e.place} (${e.period}): ${e.detail}`),
      '',
      'Note on industry/internship experience: Sumit lists student community leadership roles at Team Next Nexus (TNN), VIT-AP University, freelance/commissioned client and personal production web projects (such as NEXORA, FALCON, and Mohit Gupta Photography Portfolio), and the Deloitte Australia Data Analytics Job Simulation on Forage. No formal corporate internship is listed in his portfolio.',
    ].join('\n'),
  })

  // 4. Projects (one document per verified curated project)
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
      ...skillGroups.map((g) => `${g.category}: ${g.items.join(', ')}.`),
      `Additional Graphic & Creative Skills: ${linkedinSkills.join(', ')}.`,
      'Additional Design & Video Tools from Resume: Adobe Premiere Pro, Adobe After Effects, Canva, Adobe Photoshop, Adobe Illustrator, Figma.',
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
      'Certifications earned by Sumit Bhamu:',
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
      `Sumit Bhamu is available for collaborations, freelance projects, website development, UI/UX design, technical collaborations, and internships or opportunities.`,
      `Email: ${profile.email}`,
      `WhatsApp: ${site.contact.whatsappDisplay} (${profile.whatsapp})`,
      `GitHub: ${profile.github}`,
      `LinkedIn: ${profile.linkedin}`,
      `Instagram: ${profile.instagram}`,
      `Design Portfolio: https://nexus-sumit.vercel.app`,
      `Portfolio Contact Page: /contact (on ${site.settings.siteUrl})`,
      `Resume PDF Download: ${site.resume.pdf.split('?')[0]} (and /resume page)`,
    ].join('\n'),
  })

  // 8. Resume PDF Extraction
  const resumeRel = site.resume.pdf.split('?')[0].replace(/^\/+/, '')
  const resumePdfPath = resolve(ROOT, 'public', resumeRel)
  const resumeText = extractPdfText(resumePdfPath)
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
        text = extractPdfText(fullPath)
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
    `import type { KnowledgeChunk } from './chunker.js'\n\nexport const BUNDLED_KNOWLEDGE_CHUNKS: KnowledgeChunk[] = ${JSON.stringify(chunks, null, 2)}\n`,
  )

  console.log(`Extracted ${documents.length} documents -> ${chunks.length} chunks into data/portfolio-knowledge.json and api/_lib/knowledgeFallback.ts`)
}

main().catch((err) => {
  console.error('Failed to extract portfolio knowledge:', err)
  process.exit(1)
})

