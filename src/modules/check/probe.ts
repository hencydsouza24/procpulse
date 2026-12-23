// The network side of an uptime check.
import { connect } from 'node:net'
import { connect as connectTls } from 'node:tls'

export type Probe = { ok: boolean; detail: string }
export type Target = { kind: 'http' | 'tcp'; target: string; timeout: number; status: number; body: string }

const MAX_BODY = 1024 * 1024

async function contains(response: Response, wanted: string) {
  const decoder = new TextDecoder()
  let text = ''
  for await (const chunk of response.body ?? []) {
    text += decoder.decode(chunk, { stream: true })
    if (text.includes(wanted)) return true
    if (text.length > MAX_BODY) return false
  }
  return false
}

/** When the certificate of an https address ends. Works for certificates that are not trusted too. */
export function certificateExpiry(target: string) {
  const { hostname, port } = new URL(target)
  return new Promise<number | undefined>(resolve => {
    const socket = connectTls({ host: hostname, port: Number(port) || 443, servername: /^[\d.]+$|:/.test(hostname) ? undefined : hostname, rejectUnauthorized: false })
    const done = (at?: number) => { socket.destroy(); resolve(at) }
    socket.setTimeout(10_000, () => done())
    socket.once('secureConnect', () => done(Date.parse(socket.getPeerCertificate().valid_to) || undefined))
    socket.once('error', () => done())
  })
}

export async function probe({ kind, target, timeout, status, body }: Target): Promise<Probe> {
  if (kind === 'http') {
    const response = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(timeout * 1000) })
    if (status ? response.status !== status : response.status >= 400) {
      await response.body?.cancel()
      return { ok: false, detail: `HTTP ${response.status}${status ? `, expected ${status}` : ''}` }
    }
    if (body && !(await contains(response, body))) return { ok: false, detail: 'expected text not found' }
    await response.body?.cancel().catch(() => {})
    return { ok: true, detail: `HTTP ${response.status}` }
  }
  const { hostname, port } = new URL('tcp://' + target)
  return new Promise(resolve => {
    const socket = connect({ host: hostname, port: Number(port) })
    const done = (ok: boolean) => { socket.destroy(); resolve({ ok, detail: ok ? 'connected' : 'no connection' }) }
    socket.setTimeout(timeout * 1000, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}
