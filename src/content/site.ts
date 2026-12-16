import raw from './site.json' with { type: 'json' }
import type { SiteContent } from './types.ts'

export const site = raw as SiteContent
export type * from './types.ts'
