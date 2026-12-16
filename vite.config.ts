import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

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

export default defineConfig({
  plugins: [react(), localApiMiddleware()],
})
