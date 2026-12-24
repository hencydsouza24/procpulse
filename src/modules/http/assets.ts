import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' }

/** Built UI and public files are read once; only these exact paths are ever served. */
export function loadAssets() {
  const assets = new Map<string, { type: string; body: Buffer }>()
  for (const dir of ['web/dist', 'public']) {
    const root = join(import.meta.dirname, '../../..', dir)
    if (!existsSync(root)) continue
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      const type = TYPES[extname(file)]
      if (type) assets.set('/' + file, { type, body: readFileSync(join(root, file)) })
    }
  }
  return assets
}
