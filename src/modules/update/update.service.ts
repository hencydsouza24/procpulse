// Tells admins when a newer Procpulse is released. The server asks, so browsers never contact GitHub.
import packageJson from '../../../package.json' with { type: 'json' }

export const RELEASES_URL = 'https://api.github.com/repos/hencydsouza24/procpulse/releases/latest'
const EVERY_MS = 6 * 60 * 60 * 1000

const isNewer = (a: string, b: string) => {
  const [x, y] = [a, b].map(v => v.split('.').map(Number))
  const i = x.findIndex((n, k) => n !== y[k])
  return i >= 0 && x[i] > y[i]
}

/** Without an address nothing is ever asked. */
export function createUpdates(url?: string) {
  const current = packageJson.version
  let latest: string | undefined
  const check = async () => {
    try {
      const response = await fetch(url!, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'procpulse' }, signal: AbortSignal.timeout(10_000) })
      const { tag_name } = (await response.json()) as { tag_name?: unknown }
      const version = /^v(\d+\.\d+\.\d+)$/.exec(String(tag_name))?.[1]
      if (version) latest = isNewer(version, current) ? version : undefined
    } catch {
      // Offline or rate limited: the next check tries again.
    }
  }
  if (url) void check()
  const timer = url ? setInterval(check, EVERY_MS) : undefined
  return { version: () => ({ current, latest }), close: () => clearInterval(timer) }
}
export type Updates = ReturnType<typeof createUpdates>
