import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const envManagedKeys = new Set<string>()

function syncServerEnv() {
  const env = loadEnv('development', process.cwd(), '')
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith('VITE_') && v && (!process.env[k] || envManagedKeys.has(k))) {
      process.env[k] = v
      envManagedKeys.add(k)
    }
  }
}

function localApiMiddleware(): Plugin {
  return {
    name: 'local-api-middleware',
    configureServer(server) {
      syncServerEnv()

      server.middlewares.use('/api/admin', async (req, res, next) => {
        try {
          syncServerEnv()
          const mod = await server.ssrLoadModule('/api/admin.ts')
          await mod.default(req, res)
        } catch (err) {
          next(err)
        }
      })

      server.middlewares.use('/api/chat', async (req, res, next) => {
        try {
          syncServerEnv()
          const mod = await server.ssrLoadModule('/api/chat.ts')
          await mod.default(req, res)
        } catch (err) {
          next(err)
        }
      })
    },
  }
}

const escapeAttr = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Fills the SEO placeholders in index.html from src/content/site.json, so the
// title, description and share tags are editable from the admin page and are
// present in the static HTML that crawlers read.
function siteMetaPlugin(): Plugin {
  return {
    name: 'site-meta',
    transformIndexHtml(html) {
      const site = JSON.parse(readFileSync(resolve(process.cwd(), 'src/content/site.json'), 'utf8'))
      const s = site.settings
      const url = (s.siteUrl || 'https://www.sumitbhamu.me/').replace(/\/*$/, '/')
      const abs = (p: string) => (/^https?:\/\//.test(p) ? p : url + p.replace(/^\/+/, ''))
      const sameAs = [site.profile.github, site.profile.linkedin, site.profile.instagram].filter(Boolean)
      const ld = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Person',
        name: site.profile.name,
        url,
        image: abs(s.ogImage),
        jobTitle: s.jobTitle,
        alumniOf: site.profile.university,
        sameAs,
      }).replace(/</g, '\\u003c')
      const values: Record<string, string> = {
        SITE_URL: escapeAttr(url),
        SITE_TITLE: escapeAttr(s.siteTitle),
        SITE_NAME: escapeAttr(site.profile.name),
        SITE_DESCRIPTION: escapeAttr(s.siteDescription),
        SHARE_DESCRIPTION: escapeAttr(s.shareDescription || s.siteDescription),
        OG_IMAGE: escapeAttr(abs(s.ogImage)),
        LD_JSON: ld,
      }
      return html.replace(/%([A-Z_]+)%/g, (m, key) => values[key] ?? m)
    },
  }
}

export default defineConfig({
  plugins: [react(), localApiMiddleware(), siteMetaPlugin()],
})
