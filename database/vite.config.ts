import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// the three documents of the diagram, one JSON file each
const DATA_DIR = join(import.meta.dirname, 'data')
const NAMES = ['schemas', 'positions', 'notes']

async function readJson(name: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(join(DATA_DIR, `${name}.json`), 'utf8'))
  } catch {
    return null // no file yet (or broken): the app uses its default
  }
}

// only in `vite dev`:
//   GET /api/db          -> { schemas, positions, notes } (null when the file doesn't exist)
//   PUT /api/db/<name>   -> body saved to data/<name>.json
function dbFiles(): Plugin {
  return {
    name: 'db-files',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/db', async (req, res) => {
        try {
          const name = (req.url ?? '/').replace(/^\/+|\/+$/g, '')

          if (req.method === 'GET' && name === '') {
            const entries = await Promise.all(NAMES.map(async (n) => [n, await readJson(n)]))
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(Object.fromEntries(entries)))
            return
          }

          if (req.method === 'PUT' && NAMES.includes(name)) {
            let body = ''
            for await (const chunk of req) body += chunk
            const data = JSON.parse(body) // refuse what isn't JSON
            await mkdir(DATA_DIR, { recursive: true })
            await writeFile(join(DATA_DIR, `${name}.json`), JSON.stringify(data, null, 2) + '\n')
            res.statusCode = 204
            res.end()
            return
          }

          res.statusCode = 404
          res.end()
        } catch (e) {
          res.statusCode = 500
          res.end(String(e))
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), dbFiles()],
  server: {
    // the files are written by the app itself: no reload because of them
    watch: { ignored: ['**/data/**'] },
  },
})
