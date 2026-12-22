import raw from './site.json' with { type: 'json' }
import type { SiteContent } from './types.ts'

// Live preview: the admin page renders the site in an iframe with
// ?__preview and puts the unpublished content on its own window. Reading it
// here, before any component loads, makes every page use the draft. Only a
// same-origin parent can do this; anything else throws and is ignored.
function previewContent(): SiteContent | null {
  try {
    if (typeof window === 'undefined' || window.parent === window) return null
    if (!new URLSearchParams(window.location.search).has('__preview')) return null
    const c = (window.parent as unknown as { __ADMIN_PREVIEW_CONTENT__?: SiteContent }).__ADMIN_PREVIEW_CONTENT__
    return c && typeof c === 'object' ? c : null
  } catch {
    return null
  }
}

export const site = (previewContent() ?? raw) as SiteContent
export type * from './types.ts'
