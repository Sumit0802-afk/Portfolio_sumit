import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function localApiMiddleware(): Plugin {
  return {
    name: 'local-api-middleware',
    configureServer(server) {
      const env = loadEnv('development', process.cwd(), '')
      for (const [k, v] of Object.entries(env)) {
        if (!k.startsWith('VITE_') && !process.env[k]) {
          process.env[k] = v
        }
      }

      server.middlewares.use('/api/chat', async (req, res, next) => {
        try {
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
