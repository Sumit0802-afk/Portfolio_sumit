// Content lives in src/content/site.json (edit it from /admin).
import { site } from '../content/site.ts'

export type { SkillGroup } from '../content/types.ts'
export const skillGroups = site.skillGroups
