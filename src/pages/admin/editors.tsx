import React, { useRef, useState } from 'react'
import type { Certification, IconCard, Note, Project, SiteContent, SkillGroup, TimelineEntry, HomeSectionId, NavItemId } from '../../content/types.ts'
import { CARD_ICONS } from '../../content/icons.tsx'
import { techIcons } from '../../data/techIcons.ts'
import { DragHandle, Field, Grid, ObjectList, Section, Select, StringList, Tags, Text, Toggle, inputCls, move, useDragSort } from './fields.tsx'
import { Spinner } from './ui.tsx'

// ---------------------------------------------------------------- uploads

export type Uploader = (file: File, kind: 'image' | 'pdf') => Promise<string>
export const MediaContext = React.createContext<{
  upload: Uploader
  previews: Record<string, string>
  rawBase: string
}>({ upload: async () => '', previews: {}, rawBase: '' })

// Files uploaded in this session (or not yet deployed) aren't served by the
// live site until Vercel finishes building, so fall back to the copy on GitHub.
export function MediaImg({ src, className, alt = '' }: { src: string; className?: string; alt?: string }) {
  const { previews, rawBase } = React.useContext(MediaContext)
  const [failed, setFailed] = useState(false)
  const local = previews[src]
  const fallback = rawBase && src.startsWith('/') ? `${rawBase}/public${src.split('?')[0]}` : ''
  const url = local ?? (failed && fallback ? fallback : src)
  return <img src={url} alt={alt} className={className} onError={() => !failed && setFailed(true)} loading="lazy" />
}

export function FileField({
  label,
  value,
  onChange,
  accept,
  kind,
  hint,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  accept: string
  kind: 'image' | 'pdf'
  hint?: string
}) {
  const { upload, previews, rawBase } = React.useContext(MediaContext)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const viewUrl = previews[value] ?? value

  return (
    <Field label={label} hint={hint}>
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        {kind === 'image' && value && (
          <MediaImg key={value} src={value} className="w-28 h-20 object-cover rounded-[8px] border border-border bg-bg shrink-0" />
        )}
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          <input className={`${inputCls} !text-[13px] font-mono`} value={value} onChange={(e) => onChange(e.target.value)} />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn btn-outline !py-1.5 !text-[12.5px]"
              disabled={busy}
              onClick={(e) => {
                e.preventDefault()
                inputRef.current?.click()
              }}
            >
              {busy ? (
                <>
                  <Spinner /> Uploading…
                </>
              ) : kind === 'pdf' ? (
                'Upload new PDF'
              ) : (
                'Upload new image'
              )}
            </button>
            {kind === 'pdf' && value && (
              <a
                href={previews[value] ?? (rawBase && value.startsWith('/uploads/') ? `${rawBase}/public${value}` : viewUrl)}
                target="_blank"
                rel="noreferrer"
                className="text-[12.5px] text-accent hover:underline"
              >
                View ↗
              </a>
            )}
          </div>
          {err && <span className="text-[12.5px] text-red-400 break-words">{err}</span>}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setErr('')
          setBusy(true)
          try {
            onChange(await upload(file, kind))
          } catch (ex) {
            setErr((ex as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      />
    </Field>
  )
}

// ---------------------------------------------------------------- sections

const TIMELINE_ITEM = (): TimelineEntry => ({ period: '', title: '', place: '', detail: '' })

export function TimelineEditor({ items, onChange, addLabel }: { items: TimelineEntry[]; onChange: (v: TimelineEntry[]) => void; addLabel: string }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={TIMELINE_ITEM}
      addLabel={addLabel}
      titleOf={(e) => [e.title, e.place].filter(Boolean).join(' — ')}
      subtitleOf={(e) => e.period}
      render={(e, set) => (
        <>
          <Grid>
            <Text label="Title / role" value={e.title} onChange={(v) => set({ title: v })} />
            <Text label="Period" value={e.period} onChange={(v) => set({ period: v })} placeholder="Jan 2026 – Present" />
          </Grid>
          <Text label="Place" value={e.place} onChange={(v) => set({ place: v })} />
          <Text label="Detail" value={e.detail} onChange={(v) => set({ detail: v })} multiline />
        </>
      )}
    />
  )
}

function IconCardsEditor({ items, onChange }: { items: IconCard[]; onChange: (v: IconCard[]) => void }) {
  const iconOptions = Object.entries(CARD_ICONS).map(([value, i]) => ({ value, label: i.label }))
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={() => ({ title: '', desc: '', icon: 'star' })}
      addLabel="+ Add card"
      titleOf={(c) => c.title}
      render={(c, set) => (
        <>
          <Grid>
            <Text label="Title" value={c.title} onChange={(v) => set({ title: v })} />
            <Select label="Icon" value={c.icon} options={iconOptions} onChange={(v) => set({ icon: v })} />
          </Grid>
          <Text label="Description" value={c.desc} onChange={(v) => set({ desc: v })} multiline />
        </>
      )}
    />
  )
}

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

function ProjectsEditor({ items, onChange }: { items: Project[]; onChange: (v: Project[]) => void }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      addLabel="+ Add project"
      newItem={() => ({
        slug: '',
        name: '',
        tagline: '',
        description: '',
        features: [],
        stack: [],
        repo: '',
        demo: null,
        status: 'operational',
        image: '',
        category: '',
      })}
      titleOf={(p) => p.name}
      subtitleOf={(p) => [p.category, p.status].filter(Boolean).join(' · ')}
      render={(p, set) => (
        <>
          <Grid>
            <Text
              label="Project name"
              value={p.name}
              onChange={(v) => set(p.slug && p.slug !== slugify(p.name) ? { name: v } : { name: v, slug: slugify(v) })}
            />
            <Text
              label="Page name on this site"
              value={p.slug}
              onChange={(v) => set({ slug: slugify(v) })}
              hint={`Opens at /work/${p.slug || '…'}. Put the project's own website in "Live demo link" below.`}
            />
            <Text label="Tagline" value={p.tagline} onChange={(v) => set({ tagline: v })} />
            <Text label="Category" value={p.category} onChange={(v) => set({ category: v })} />
          </Grid>
          <Text label="Description" value={p.description} onChange={(v) => set({ description: v })} multiline />
          <StringList label="Features" value={p.features} onChange={(v) => set({ features: v })} addLabel="+ Add feature" />
          <Tags label="Tech stack" value={p.stack} onChange={(v) => set({ stack: v })} />
          <Grid>
            <Text label="GitHub repo link" value={p.repo} onChange={(v) => set({ repo: v })} placeholder="https://github.com/…" />
            <Text
              label="Live demo link"
              value={p.demo ?? ''}
              onChange={(v) => set({ demo: v.trim() ? v : null })}
              placeholder="Leave empty if there is no demo"
            />
            <Select
              label="Status"
              value={p.status}
              onChange={(v) => set({ status: v as Project['status'] })}
              options={[
                { value: 'operational', label: 'Operational (live)' },
                { value: 'prototype', label: 'Prototype' },
                { value: 'concept', label: 'Concept' },
              ]}
            />
          </Grid>
          <FileField
            label="Cover image"
            value={p.image}
            onChange={(v) => set({ image: v })}
            accept="image/png,image/jpeg,image/webp,image/gif"
            kind="image"
            hint="WEBP or JPG works best, under 3 MB."
          />
        </>
      )}
    />
  )
}

function SkillsEditor({ items, onChange }: { items: SkillGroup[]; onChange: (v: SkillGroup[]) => void }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={() => ({ category: '', items: [] })}
      addLabel="+ Add skill group"
      titleOf={(g) => `${g.category} (${g.items.length})`}
      render={(g, set) => {
        const missing = g.items.filter((i) => !techIcons[i])
        return (
          <>
            <Text label="Group name" value={g.category} onChange={(v) => set({ category: v })} />
            <Tags label="Skills" value={g.items} onChange={(v) => set({ items: v })} />
            {missing.length > 0 && (
              <p className="text-[12px] text-muted/80">
                No logo available for these, so they won't appear in the toolkit grid (they still show on the Resume page): {missing.join(', ')}
              </p>
            )}
          </>
        )
      }}
    />
  )
}

function CertificationsEditor({ items, onChange }: { items: Certification[]; onChange: (v: Certification[]) => void }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={() => ({ name: '', issuer: '', url: '' })}
      addLabel="+ Add certificate"
      titleOf={(c) => c.name}
      subtitleOf={(c) => c.issuer}
      render={(c, set) => (
        <>
          <Text label="Certificate name" value={c.name} onChange={(v) => set({ name: v })} />
          <Grid>
            <Text label="Issuer" value={c.issuer} onChange={(v) => set({ issuer: v })} />
            <Text label="Link" value={c.url} onChange={(v) => set({ url: v })} />
          </Grid>
        </>
      )}
    />
  )
}

function NotesEditor({ items, onChange }: { items: Note[]; onChange: (v: Note[]) => void }) {
  return (
    <ObjectList
      items={items}
      onChange={onChange}
      newItem={() => ({ slug: '', title: '', category: '', readTime: '3 min', summary: '', body: [''] })}
      addLabel="+ Add note"
      titleOf={(n) => n.title}
      render={(n, set) => (
        <>
          <Grid>
            <Text
              label="Title"
              value={n.title}
              onChange={(v) => set(n.slug && n.slug !== slugify(n.title) ? { title: v } : { title: v, slug: slugify(v) })}
            />
            <Text label="Slug (URL)" value={n.slug} onChange={(v) => set({ slug: slugify(v) })} hint={`Page: /notes/${n.slug || '…'}`} />
            <Text label="Category" value={n.category} onChange={(v) => set({ category: v })} />
            <Text label="Read time" value={n.readTime} onChange={(v) => set({ readTime: v })} />
          </Grid>
          <Text label="Summary" value={n.summary} onChange={(v) => set({ summary: v })} multiline />
          <StringList label="Paragraphs" value={n.body} onChange={(v) => set({ body: v })} multiline addLabel="+ Add paragraph" />
        </>
      )}
    />
  )
}


// ---------------------------------------------------------------- tabs

export type Edit = (fn: (d: SiteContent) => void) => void

export interface ContentTab {
  id: string
  label: string
  group: 'Content' | 'Site'
  render: (c: SiteContent, edit: Edit) => React.ReactNode
}

export const CONTENT_TABS: ContentTab[] = [
  {
    id: 'profile',
    label: 'Profile & links',
    group: 'Content',
    render: (c, edit) => (
      <Section title="Profile">
        <Grid>
          {(
            [
              ['name', 'Name'],
              ['role', 'Role'],
              ['university', 'University'],
              ['graduation', 'Graduation year'],
              ['location', 'Location'],
              ['email', 'Email'],
              ['whatsapp', 'WhatsApp link'],
              ['github', 'GitHub link'],
              ['linkedin', 'LinkedIn link'],
              ['instagram', 'Instagram link'],
            ] as const
          ).map(([k, label]) => (
            <Text key={k} label={label} value={c.profile[k]} onChange={(v) => edit((d) => void (d.profile[k] = v))} />
          ))}
        </Grid>
        <Text label="Headline" value={c.profile.headline} onChange={(v) => edit((d) => void (d.profile.headline = v))} />
      </Section>
    ),
  },
  {
    id: 'home',
    label: 'Home page',
    group: 'Content',
    render: (c, edit) => (
      <>
        <Section title="Hero (top of the page)">
          <Text label="Headline (line 1)" value={c.hero.headline} onChange={(v) => edit((d) => void (d.hero.headline = v))} />
          <Text label="Headline (italic line 2)" value={c.hero.headlineEmphasis} onChange={(v) => edit((d) => void (d.hero.headlineEmphasis = v))} />
          <Text label="Subtitle" value={c.hero.subtitle} onChange={(v) => edit((d) => void (d.hero.subtitle = v))} multiline />
          <Grid>
            <Text label="Main button" value={c.hero.primaryButton} onChange={(v) => edit((d) => void (d.hero.primaryButton = v))} />
            <Text label="Second button" value={c.hero.secondaryButton} onChange={(v) => edit((d) => void (d.hero.secondaryButton = v))} />
          </Grid>
          <StringList label="Tags (line under the buttons)" value={c.hero.tags} onChange={(v) => edit((d) => void (d.hero.tags = v))} />
        </Section>
        <Section title="Section headings">
          <Grid>
            <Text label="Work: small label" value={c.home.workEyebrow} onChange={(v) => edit((d) => void (d.home.workEyebrow = v))} />
            <Text label="Work: title" value={c.home.workTitle} onChange={(v) => edit((d) => void (d.home.workTitle = v))} />
            <Text label="What I do: small label" value={c.home.whatIDoEyebrow} onChange={(v) => edit((d) => void (d.home.whatIDoEyebrow = v))} />
            <Text label="What I do: title" value={c.home.whatIDoTitle} onChange={(v) => edit((d) => void (d.home.whatIDoTitle = v))} />
            <Text label="Toolkit: small label" value={c.home.toolkitEyebrow} onChange={(v) => edit((d) => void (d.home.toolkitEyebrow = v))} />
            <Text label="Toolkit: title" value={c.home.toolkitTitle} onChange={(v) => edit((d) => void (d.home.toolkitTitle = v))} />
            <Text label="Exploring: small label" value={c.home.exploringEyebrow} onChange={(v) => edit((d) => void (d.home.exploringEyebrow = v))} />
            <Text label="Exploring: title" value={c.home.exploringTitle} onChange={(v) => edit((d) => void (d.home.exploringTitle = v))} />
          </Grid>
        </Section>
        <Section title="What I do (cards)">
          <IconCardsEditor items={c.home.whatIDo} onChange={(v) => edit((d) => void (d.home.whatIDo = v))} />
        </Section>
        <Section title="Currently exploring (cards)">
          <IconCardsEditor items={c.home.exploring} onChange={(v) => edit((d) => void (d.home.exploring = v))} />
        </Section>
        <Section title="Contact box (end of the page)">
          <Text label="Badge" value={c.home.ctaBadge} onChange={(v) => edit((d) => void (d.home.ctaBadge = v))} />
          <Grid>
            <Text label="Title start" value={c.home.ctaTitle} onChange={(v) => edit((d) => void (d.home.ctaTitle = v))} />
            <Text label="Title (blue italic word)" value={c.home.ctaTitleEmphasis} onChange={(v) => edit((d) => void (d.home.ctaTitleEmphasis = v))} />
            <Text label="Title end (line 2)" value={c.home.ctaTitleEnd} onChange={(v) => edit((d) => void (d.home.ctaTitleEnd = v))} />
            <Text label="Button" value={c.home.ctaButton} onChange={(v) => edit((d) => void (d.home.ctaButton = v))} />
          </Grid>
          <Text label="Text" value={c.home.ctaText} onChange={(v) => edit((d) => void (d.home.ctaText = v))} multiline />
        </Section>
      </>
    ),
  },
  {
    id: 'about',
    label: 'About',
    group: 'Content',
    render: (c, edit) => (
      <>
        <Section title="About intro">
          <Grid>
            <Text label="Small label" value={c.about.eyebrow} onChange={(v) => edit((d) => void (d.about.eyebrow = v))} />
            <Text label="Title" value={c.about.title} onChange={(v) => edit((d) => void (d.about.title = v))} />
          </Grid>
          <StringList label="Bio paragraphs" value={c.about.paragraphs} multiline onChange={(v) => edit((d) => void (d.about.paragraphs = v))} addLabel="+ Add paragraph" />
          <Text label="Interests heading" value={c.about.interestsTitle} onChange={(v) => edit((d) => void (d.about.interestsTitle = v))} />
          <StringList label="Technical interests" value={c.about.interests} onChange={(v) => edit((d) => void (d.about.interests = v))} />
          <FileField
            label="Portrait photo"
            value={c.about.portrait}
            onChange={(v) => edit((d) => void (d.about.portrait = v))}
            accept="image/png,image/jpeg,image/webp"
            kind="image"
          />
          <Toggle label="Show signature on photo" value={c.about.showSignature} onChange={(v) => edit((d) => void (d.about.showSignature = v))} />
        </Section>
        <Section title="Skills (About page tags)">
          <Tags label="Skills" value={c.linkedinSkills} onChange={(v) => edit((d) => void (d.linkedinSkills = v))} />
        </Section>
      </>
    ),
  },
  {
    id: 'projects',
    label: 'Projects',
    group: 'Content',
    render: (c, edit) => (
      <Section title="Projects (shown on the site in this order)">
        <ProjectsEditor items={c.projects} onChange={(v) => edit((d) => void (d.projects = v))} />
      </Section>
    ),
  },
  {
    id: 'experience',
    label: 'Experience & education',
    group: 'Content',
    render: (c, edit) => (
      <>
        <Section title="Experience">
          <TimelineEditor items={c.experience} onChange={(v) => edit((d) => void (d.experience = v))} addLabel="+ Add experience" />
        </Section>
        <Section title="Education timeline">
          <TimelineEditor items={c.timeline} onChange={(v) => edit((d) => void (d.timeline = v))} addLabel="+ Add education" />
        </Section>
      </>
    ),
  },
  {
    id: 'certs',
    label: 'Certifications',
    group: 'Content',
    render: (c, edit) => (
      <Section title="Certifications">
        <CertificationsEditor items={c.certifications} onChange={(v) => edit((d) => void (d.certifications = v))} />
      </Section>
    ),
  },
  {
    id: 'skills',
    label: 'Tech toolkit',
    group: 'Content',
    render: (c, edit) => (
      <Section title="Skill groups (Home toolkit, Infra, Resume)">
        <SkillsEditor items={c.skillGroups} onChange={(v) => edit((d) => void (d.skillGroups = v))} />
      </Section>
    ),
  },
  {
    id: 'notes',
    label: 'Notes',
    group: 'Content',
    render: (c, edit) => (
      <Section title="Notes / blog">
        <NotesEditor items={c.notes} onChange={(v) => edit((d) => void (d.notes = v))} />
      </Section>
    ),
  },
  {
    id: 'other',
    label: 'Resume, chatbot, footer',
    group: 'Content',
    render: (c, edit) => (
      <>
        <Section title="Resume">
          <FileField
            label="Resume PDF"
            value={c.resume.pdf}
            onChange={(v) => edit((d) => void (d.resume.pdf = v))}
            accept="application/pdf"
            kind="pdf"
          />
          <Text label="Download file name" value={c.resume.downloadName} onChange={(v) => edit((d) => void (d.resume.downloadName = v))} />
        </Section>
        <Section title="Chatbot">
          <Text label="Welcome message" value={c.chatbot.welcome} multiline onChange={(v) => edit((d) => void (d.chatbot.welcome = v))} />
          <StringList label="Suggested questions" value={c.chatbot.suggestedQuestions} onChange={(v) => edit((d) => void (d.chatbot.suggestedQuestions = v))} />
        </Section>
        <Section title="Footer">
          <Text label="Footer tagline" value={c.footer.tagline} onChange={(v) => edit((d) => void (d.footer.tagline = v))} />
        </Section>
      </>
    ),
  },
  {
    id: 'pages',
    label: 'Page headers',
    group: 'Content',
    render: (c, edit) => (
      <>
        {(
          [
            ['work', 'Work page'],
            ['infra', 'Tech stack page'],
            ['github', 'GitHub section (Home)'],
          ] as const
        ).map(([k, title]) => (
          <Section key={k} title={title}>
            <Grid>
              <Text label="Small label" value={c.pages[k].eyebrow} onChange={(v) => edit((d) => void (d.pages[k].eyebrow = v))} />
              <Text label="Title" value={c.pages[k].title} onChange={(v) => edit((d) => void (d.pages[k].title = v))} />
            </Grid>
            <Text label="Description" value={c.pages[k].description} multiline onChange={(v) => edit((d) => void (d.pages[k].description = v))} />
          </Section>
        ))}
        <Section title="Notes page">
          <Grid>
            <Text label="Small label" value={c.pages.notes.eyebrow} onChange={(v) => edit((d) => void (d.pages.notes.eyebrow = v))} />
            <Text label="Title" value={c.pages.notes.title} onChange={(v) => edit((d) => void (d.pages.notes.title = v))} />
          </Grid>
          <Text label="Description" value={c.pages.notes.description} multiline onChange={(v) => edit((d) => void (d.pages.notes.description = v))} />
          <Grid>
            <Text label="Empty state title" value={c.pages.notes.emptyTitle} onChange={(v) => edit((d) => void (d.pages.notes.emptyTitle = v))} />
            <Text label="Empty state text" value={c.pages.notes.emptyText} onChange={(v) => edit((d) => void (d.pages.notes.emptyText = v))} />
          </Grid>
        </Section>
        <Section title="Resume page">
          <Text label="Small label" value={c.pages.resume.eyebrow} onChange={(v) => edit((d) => void (d.pages.resume.eyebrow = v))} />
        </Section>
      </>
    ),
  },
  {
    id: 'contact',
    label: 'Contact page',
    group: 'Content',
    render: (c, edit) => (
      <>
        <Section title="Contact page" description="The headline and badge are shared with the contact box on the Home page (Home page → Contact box).">
          <Text label="Subtitle" value={c.contact.subtitle} multiline onChange={(v) => edit((d) => void (d.contact.subtitle = v))} />
          <Grid>
            <Text label="Form: small label" value={c.contact.formEyebrow} onChange={(v) => edit((d) => void (d.contact.formEyebrow = v))} />
            <Text label="Form: title" value={c.contact.formTitle} onChange={(v) => edit((d) => void (d.contact.formTitle = v))} />
          </Grid>
          <Text label="Form: text" value={c.contact.formText} multiline onChange={(v) => edit((d) => void (d.contact.formText = v))} />
          <StringList label="Project type options" value={c.contact.projectTypes} onChange={(v) => edit((d) => void (d.contact.projectTypes = v))} addLabel="+ Add option" />
          <Grid>
            <Text label="Other ways: small label" value={c.contact.otherEyebrow} onChange={(v) => edit((d) => void (d.contact.otherEyebrow = v))} />
            <Text label="Other ways: text" value={c.contact.otherText} onChange={(v) => edit((d) => void (d.contact.otherText = v))} />
            <Text label="WhatsApp number shown" value={c.contact.whatsappDisplay} onChange={(v) => edit((d) => void (d.contact.whatsappDisplay = v))} />
            <Text label="Instagram handle shown" value={c.contact.instagramDisplay} onChange={(v) => edit((d) => void (d.contact.instagramDisplay = v))} />
          </Grid>
          <p className="text-[12.5px] text-muted">Links for email, WhatsApp, GitHub, LinkedIn and Instagram are in Profile &amp; links.</p>
        </Section>
      </>
    ),
  },
  {
    id: 'settings',
    label: 'Settings & SEO',
    group: 'Site',
    render: (c, edit) => (
      <>
        <Section title="Search & sharing (SEO)" description="Used for the browser tab, Google results and link previews. Changes go live with the next publish.">
          <Text label="Site title" value={c.settings.siteTitle} maxLength={120} hint="Aim for under 60 characters." onChange={(v) => edit((d) => void (d.settings.siteTitle = v))} />
          <Text
            label="Meta description"
            value={c.settings.siteDescription}
            multiline
            maxLength={320}
            hint="Aim for 120–160 characters."
            onChange={(v) => edit((d) => void (d.settings.siteDescription = v))}
          />
          <Text
            label="Share description (WhatsApp, LinkedIn, X previews)"
            value={c.settings.shareDescription}
            multiline
            maxLength={320}
            onChange={(v) => edit((d) => void (d.settings.shareDescription = v))}
          />
          <Grid>
            <Text label="Site URL" value={c.settings.siteUrl} onChange={(v) => edit((d) => void (d.settings.siteUrl = v))} />
            <Text label="Job title (Google profile data)" value={c.settings.jobTitle} onChange={(v) => edit((d) => void (d.settings.jobTitle = v))} />
          </Grid>
          <FileField
            label="Share image"
            value={c.settings.ogImage}
            onChange={(v) => edit((d) => void (d.settings.ogImage = v))}
            accept="image/png,image/jpeg,image/webp"
            kind="image"
            hint="Shown when the site link is shared. 1200×630 works best."
          />
          <SeoPreview title={c.settings.siteTitle} description={c.settings.siteDescription} url={c.settings.siteUrl} />
        </Section>
        <Section title="Branding">
          <Grid>
            <Text label="Logo letter" value={c.settings.logoLetter} maxLength={3} onChange={(v) => edit((d) => void (d.settings.logoLetter = v))} />
            <Text label="Mascot greeting (Home)" value={c.settings.greeting} maxLength={80} onChange={(v) => edit((d) => void (d.settings.greeting = v))} />
          </Grid>
          <p className="text-[12.5px] text-muted">Profile photo: About → Portrait photo. Name: Profile &amp; links.</p>
        </Section>
        <Section title="Home page sections" description="Drag to change the order. Switch off to hide a section. The hero always stays on top.">
          <HomeSectionsEditor value={c.sections.home} onChange={(v) => edit((d) => void (d.sections.home = v))} />
        </Section>
        <Section title="Top navigation" description="Drag to reorder, rename or hide links in the top menu.">
          <NavEditor value={c.sections.nav} onChange={(v) => edit((d) => void (d.sections.nav = v))} />
        </Section>
      </>
    ),
  },
]

const HOME_SECTION_LABELS: Record<HomeSectionId, string> = {
  work: 'Selected work (projects)',
  whatIDo: 'What I do',
  github: 'GitHub analytics',
  toolkit: 'Technical toolkit',
  about: 'About intro',
  exploring: 'Currently exploring',
  contact: 'Contact box',
}

function SortableRows<T>({
  value,
  onChange,
  render,
}: {
  value: T[]
  onChange: (v: T[]) => void
  render: (item: T, set: (patch: Partial<T>) => void, i: number) => React.ReactNode
}) {
  const { rowProps, handleProps } = useDragSort(value.length, (from, to) => onChange(move(value, from, to)))
  const btn = 'h-8 w-8 rounded-[8px] border border-border text-muted text-[13px] hover:text-ink hover:border-accent/50 disabled:opacity-30'
  return (
    <ul className="flex flex-col gap-2">
      {value.map((item, i) => (
        <li
          key={i}
          {...rowProps(i)}
          className="flex items-center gap-2 rounded-[12px] border border-border bg-bg/60 px-2.5 py-2 data-[drop=true]:border-accent data-[drop=true]:bg-accent/[0.06]"
        >
          <DragHandle {...handleProps(i)} />
          <div className="flex-1 min-w-0 flex flex-wrap items-center gap-3">{render(item, (patch) => onChange(value.map((x, j) => (j === i ? { ...x, ...patch } : x))), i)}</div>
          <button type="button" className={btn} disabled={i === 0} onClick={() => onChange(move(value, i, i - 1))} aria-label="Move up">
            ↑
          </button>
          <button type="button" className={btn} disabled={i === value.length - 1} onClick={() => onChange(move(value, i, i + 1))} aria-label="Move down">
            ↓
          </button>
        </li>
      ))}
    </ul>
  )
}

function HomeSectionsEditor({
  value,
  onChange,
}: {
  value: { id: HomeSectionId; visible: boolean }[]
  onChange: (v: { id: HomeSectionId; visible: boolean }[]) => void
}) {
  return (
    <SortableRows
      value={value}
      onChange={onChange}
      render={(s, set) => (
        <>
          <span className={`flex-1 min-w-[140px] text-[14px] ${s.visible ? 'text-ink' : 'text-muted line-through'}`}>{HOME_SECTION_LABELS[s.id] ?? s.id}</span>
          <Toggle label={s.visible ? 'Shown' : 'Hidden'} value={s.visible} onChange={(v) => set({ visible: v })} />
        </>
      )}
    />
  )
}

function NavEditor({
  value,
  onChange,
}: {
  value: { id: NavItemId; label: string; visible: boolean }[]
  onChange: (v: { id: NavItemId; label: string; visible: boolean }[]) => void
}) {
  return (
    <SortableRows
      value={value}
      onChange={onChange}
      render={(n, set) => (
        <>
          <input className={`${inputCls} flex-1 min-w-[120px] !py-1.5`} value={n.label} maxLength={40} onChange={(e) => set({ label: e.target.value })} aria-label={`Label for ${n.id}`} />
          <span className="text-[12px] text-muted font-mono w-14">{n.id}</span>
          <Toggle label={n.visible ? 'Shown' : 'Hidden'} value={n.visible} onChange={(v) => set({ visible: v })} />
        </>
      )}
    />
  )
}

function SeoPreview({ title, description, url }: { title: string; description: string; url: string }) {
  const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
  return (
    <div className="rounded-[12px] border border-border bg-white p-4 max-w-[600px]">
      <p className="text-[12px] text-[#4d5156] truncate">{url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</p>
      <p className="text-[18px] leading-snug text-[#1a0dab] truncate">{cut(title, 62) || 'Site title'}</p>
      <p className="text-[13px] leading-snug text-[#4d5156] mt-0.5">{cut(description, 160) || 'Meta description'}</p>
      <p className="text-[11px] text-[#70757a] mt-2">Google result preview (approximate)</p>
    </div>
  )
}
