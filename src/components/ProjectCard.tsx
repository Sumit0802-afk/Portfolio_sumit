import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import Heading from './ui/Heading.tsx'
import RollText from './ui/RollText.tsx'
import type { Project } from '../data/projects.ts'
import { timeAgo } from '../lib/github.ts'
import { normalizeExternalUrl } from '../lib/useProjects.ts'

function hostname(url: string | null): string {
  if (!url) return ''
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

// Curated projects open their detail page; auto-added GitHub repos open their
// live demo (or GitHub repo when no demo URL is set) in a new tab.
function CardLink({
  project,
  demoUrl,
  repoUrl,
  className,
  children,
}: {
  project: Project
  demoUrl: string | null
  repoUrl: string | null
  className?: string
  children: React.ReactNode
}) {
  const externalTarget = demoUrl ?? repoUrl
  if (project.auto && externalTarget) {
    return (
      <a
        href={externalTarget}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        aria-label={`Open ${project.name}${demoUrl ? ' live site' : ' GitHub repository'}`}
      >
        {children}
      </a>
    )
  }
  return (
    <Link to={`/work/${project.slug}`} className={className}>
      {children}
    </Link>
  )
}

export default function ProjectCard({ project, compact = false }: { project: Project; compact?: boolean }) {
  const repoUrl = normalizeExternalUrl(project.repo)
  const demoUrl = normalizeExternalUrl(project.demo)
  const overlayLabel = project.auto ? (demoUrl ? 'Open live' : 'Open repo') : 'View project'

  return (
    <article className={`group flex flex-col ${compact ? 'gap-3.5' : 'gap-5'}`}>
      <CardLink
        project={project}
        demoUrl={demoUrl}
        repoUrl={repoUrl}
        className="roll-host relative block rounded-card overflow-hidden border border-border bg-bg-raised transition-colors duration-700 ease-cine hover:border-accent/45"
      >
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-border bg-black/40">
          <span className="w-2.5 h-2.5 rounded-full bg-white/15 shrink-0" />
          <span className="w-2.5 h-2.5 rounded-full bg-white/15 shrink-0" />
          <span className="w-2.5 h-2.5 rounded-full bg-white/15 shrink-0" />
          {demoUrl && (
            <span className="ml-2 text-[11px] font-mono text-muted truncate">{hostname(demoUrl)}</span>
          )}
        </div>

        <div className={`relative ${compact ? 'aspect-[16/8.5]' : 'aspect-[16/10]'} overflow-hidden bg-black/40`}>
          <img
            src={project.image}
            alt={`${project.name} preview`}
            loading={compact ? 'eager' : 'lazy'}
            decoding="async"
            className="w-full h-full object-cover object-top scale-[1.04] transition-transform duration-[1600ms] ease-cine group-hover:scale-[1.08]"
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(3,6,12,0.1)_0%,rgba(3,6,12,0.02)_42%,rgba(3,6,12,0.72)_100%)] opacity-70 transition-opacity duration-700 ease-cine group-hover:opacity-100"
          />

          {/* Desktop glassmorphic pill */}
          <span
            aria-hidden="true"
            className="hidden md:flex items-center gap-3 absolute bottom-5 right-5 rounded-full border border-accent/35 bg-[#03060c]/70 px-5 py-3 font-mono text-[11px] font-medium uppercase tracking-[0.22em] text-ink backdrop-blur-xl shadow-[0_0_24px_-6px_rgba(77,163,255,0.4)] transition-all duration-700 ease-cine group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 [@media(hover:hover)]:translate-y-6 [@media(hover:hover)]:opacity-0"
          >
            <RollText hover="Explore">{overlayLabel}</RollText>
            {project.auto ? (
              <ArrowUpRight
                size={16}
                strokeWidth={1.5}
                className="text-accent transition-transform duration-700 ease-cine group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              />
            ) : (
              <ArrowRight
                size={16}
                strokeWidth={1.5}
                className="text-accent transition-transform duration-700 ease-cine group-hover:translate-x-1.5"
              />
            )}
          </span>

          {/* Mobile compact cue */}
          <span
            aria-hidden="true"
            className="md:hidden absolute bottom-3.5 right-3.5 inline-flex items-center gap-2 rounded-full border border-accent/30 bg-[#03060c]/75 px-3.5 py-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.2em] text-ink backdrop-blur-xl"
          >
            <span>{overlayLabel}</span>
            {project.auto ? (
              <ArrowUpRight size={14} strokeWidth={1.5} className="text-accent" />
            ) : (
              <ArrowRight size={14} strokeWidth={1.5} className="text-accent" />
            )}
          </span>
        </div>
      </CardLink>

      <div className="flex items-start justify-between gap-4">
        <Heading
          tag="h3"
          className={`${compact ? 'text-xl sm:text-2xl line-clamp-2' : 'text-2xl sm:text-[28px]'} font-serif leading-tight`}
        >
          <CardLink
            project={project}
            demoUrl={demoUrl}
            repoUrl={repoUrl}
            className="hover:text-accent transition-colors duration-300 ease-cine"
          >
            {project.name}
          </CardLink>
        </Heading>
        <span className="status-pill shrink-0 mt-1.5">{project.category}</span>
      </div>

      {project.updatedAt && (
        <span className="-mt-2 font-mono text-[11px] text-muted inline-flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-accent shadow-[0_0_6px_rgba(77,163,255,0.7)]" aria-hidden="true" />
          Updated {timeAgo(project.updatedAt)}
        </span>
      )}

      <p className={`text-muted text-[15px] leading-relaxed ${compact ? 'line-clamp-2' : ''}`}>{project.description}</p>

      {project.features.length > 0 && !compact && (
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13.5px] text-muted">
          {project.features.slice(0, 3).map((f) => (
            <span key={f} className="inline-flex items-start gap-1.5">
              <span className="text-accent">—</span> {f}
            </span>
          ))}
        </div>
      )}

      <div className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border ${compact ? 'pt-3.5' : 'pt-4'}`}>
        <span className="font-mono text-xs text-muted">{project.stack.join(', ')}</span>
        <div className="relative z-10 flex flex-wrap items-center gap-2.5 text-xs sm:text-[13px]">
          <Link
            to={`/work/${project.slug}`}
            aria-label={`View details for ${project.name}`}
            className="group/link roll-host inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-raised/90 px-3 py-1.5 text-ink font-medium hover:border-accent/55 hover:bg-accent/[0.12] hover:text-accent transition-all duration-200"
          >
            <RollText hover="Explore">View details</RollText>
            <ArrowRight
              size={14}
              strokeWidth={1.6}
              aria-hidden="true"
              className="text-accent transition-transform duration-300 ease-cine group-hover/link:translate-x-1"
            />
          </Link>
          {repoUrl && (
            <a
              href={repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${project.name} GitHub repository`}
              className="group/link inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-raised/90 px-3 py-1.5 text-muted hover:border-accent/55 hover:bg-accent/[0.12] hover:text-accent transition-all duration-200"
            >
              <span>GitHub repo</span>
              <ArrowUpRight
                size={13}
                strokeWidth={1.6}
                aria-hidden="true"
                className="text-accent/80 transition-transform duration-300 ease-cine group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5 group-hover/link:text-accent"
              />
            </a>
          )}
          {demoUrl && (
            <a
              href={demoUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${project.name} live site`}
              className="group/link inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/[0.12] px-3 py-1.5 text-white font-medium hover:border-accent/75 hover:bg-accent/25 hover:shadow-[0_0_16px_-4px_rgba(77,163,255,0.5)] transition-all duration-200"
            >
              <span>Visit site</span>
              <ArrowUpRight
                size={13}
                strokeWidth={1.7}
                aria-hidden="true"
                className="text-accent transition-transform duration-300 ease-cine group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5"
              />
            </a>
          )}
        </div>
      </div>
    </article>
  )
}
