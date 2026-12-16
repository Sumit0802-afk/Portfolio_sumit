// Content lives in src/content/site.json (edit it from /admin).
import { site } from '../content/site.ts'
import type { Project } from '../content/types.ts'

export type { Project, ProjectStatus } from '../content/types.ts'
export const projects: Project[] = site.projects
