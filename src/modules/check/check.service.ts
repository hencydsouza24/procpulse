// Uptime checks: asks each address on its own interval and reports what does not answer.
import type { Span } from '../../config/ranges.ts'
import type { Channel, Notifier } from '../notification/notification.service.ts'
import { atLeast, createWatches, isWebUrl } from '../notification/watch.service.ts'
import type { Db } from '../db/db.service.ts'
import { certificateExpiry, probe, type Probe, type Target } from './probe.ts'

/** 0 or empty turns each of the options off; status 0 accepts anything below 400. */
type Check = Channel & Target & { id: number; name: string; interval: number; retries: number; maxLatency: number; sslDays: number; isPublic: number }

const TICK_MS = 250
const DAY_MS = 24 * 60 * 60 * 1000
const SSL_EVERY_MS = 60 * 60 * 1000
const STATUS_DAYS = 30
/** Anyone can ask for the status page, so its history is read from the database at most this often. */
const STATUS_CACHE_MS = 60_000

function problem(v: any) {
  const target = v.kind === 'http' ? isWebUrl(v.target) : v.kind === 'tcp' && /^[^\s/]+:\d{1,5}$/.test(v.target) && URL.canParse('tcp://' + v.target)
  if (!target) return 'give an http(s) address, or host:port for TCP'
  if (![v.status, v.retries, v.maxLatency, v.sslDays].every(n => atLeast(n, 0))) return 'status, retries, latency and certificate days must be numbers, 0 or more'
  if (!atLeast(v.interval, 0.2) || !atLeast(v.timeout, 0.1)) return 'interval and timeout are in seconds'
}

export async function createChecks(db: Db, notifier: Notifier) {
  const checked = new Map<number, number>()
  const probing = new Set<number>()
  const last = new Map<number, Probe & { at: number; latency: number }>()
  const failures = new Map<number, number>()
  const certificates = new Map<number, { checkedAt: number; expires?: number }>()
  let closed = false
  let publicHistory: { readAt: number; rows: ReturnType<typeof readPublic> } | undefined

  const run = async (check: Check) => {
    const started = performance.now()
    const { ok, detail } = await probe(check).catch(() => ({ ok: false, detail: 'no answer' }))
    const latency = Math.round(performance.now() - started)
    const secure = check.kind === 'http' && check.target.startsWith('https:')
    if (secure && Date.now() - (certificates.get(check.id)?.checkedAt ?? 0) > SSL_EVERY_MS) {
      certificates.set(check.id, { checkedAt: Date.now(), expires: await certificateExpiry(check.target) })
    }
    // The check may have been deleted or paused while it ran.
    if (closed || !checks.active().some(c => c.id === check.id)) return
    const at = Date.now()
    last.set(check.id, { at, ok, detail, latency })
    db.insert('check_samples', { check_id: check.id, at, ok: Number(ok), latency })
    const failed = ok ? 0 : (failures.get(check.id) ?? 0) + 1
    failures.set(check.id, failed)
    const subject = { server: 'uptime', process: check.name, processId: -1 }
    const report = (what: string, failing: boolean, text: string) => notifier.report(`check ${check.id}${what}`, failing, check, text, subject)
    if (ok || failed > check.retries) report('', !ok, `${check.name} is not answering`)
    if (check.maxLatency && ok) report(' latency', latency > check.maxLatency, `${check.name} took longer than ${check.maxLatency} ms`)
    const expires = certificates.get(check.id)?.expires
    if (check.sslDays && expires) {
      const days = Math.floor((expires - at) / DAY_MS)
      report(' certificate', days <= check.sslDays, `${check.name}: certificate ${days < 0 ? 'has expired' : `expires in ${days} days`}`)
    }
  }

  const checks = await createWatches<Check>(db, notifier, {
    table: 'uptime_checks',
    key: 'check',
    columns: ['kind', 'target', 'interval', 'timeout', 'status', 'body', 'retries', 'maxLatency', 'sslDays', 'isPublic'],
    lists: [],
    defaults: { interval: 60, timeout: 10, status: 0, retries: 0, maxLatency: 0, sslDays: 0, isPublic: 0 },
    clean(v) {
      v.body = String(v.body ?? '').slice(0, 500)
      v.isPublic = Number(Boolean(v.isPublic))
    },
    problem,
    async describe(id) {
      await db.flush()
      const { uptime } = await db.get('SELECT AVG(ok) AS uptime FROM check_samples WHERE check_id = ? AND at >= ?', id, Date.now() - DAY_MS)
      return { last: last.get(id), sslExpires: certificates.get(id)?.expires, uptime }
    },
    changed(id) {
      publicHistory = undefined
      for (const map of [failures, checked, certificates]) map.delete(id)
    },
    async removed(id) {
      await db.flush()
      await db.run('DELETE FROM check_samples WHERE check_id = ?', id)
      last.delete(id)
    },
  })
  const timer = setInterval(() => {
    for (const check of checks.active()) {
      if (probing.has(check.id) || Date.now() - (checked.get(check.id) ?? 0) < check.interval * 1000) continue
      probing.add(check.id)
      checked.set(check.id, Date.now())
      run(check).catch(error => console.error(`uptime check "${check.name}" failed to run:`, error)).finally(() => probing.delete(check.id))
    }
  }, TICK_MS)

  async function readPublic() {
    await db.flush()
    const shown = await db.all<Pick<Check, 'id' | 'name' | 'retries'> & { paused: number }>('SELECT id, name, retries, paused FROM uptime_checks WHERE isPublic = 1 ORDER BY name, id')
    const today = Math.floor(Date.now() / DAY_MS)
    const days = Array.from({ length: STATUS_DAYS }, (_, i) => today - STATUS_DAYS + 1 + i)
    const rows = shown.length ? await db.all<{ id: number; day: number; up: number; n: number }>(`SELECT check_id AS id, at / ${DAY_MS} AS day, SUM(ok) AS up, COUNT(*) AS n FROM check_samples
      WHERE check_id IN (${shown.map(() => '?')}) AND at >= ? GROUP BY check_id, at / ${DAY_MS}`, ...shown.map(c => c.id), days[0] * DAY_MS) : []
    return {
      at: days.map(d => d * DAY_MS),
      checks: shown.map(c => {
        const own = rows.filter(r => r.id === c.id)
        const n = own.reduce((sum, r) => sum + r.n, 0)
        const byDay = new Map(own.map(r => [r.day, r.up / r.n]))
        return { ...c, uptime: n ? own.reduce((sum, r) => sum + r.up, 0) / n : null, days: days.map(d => byDay.get(d) ?? null) }
      }),
    }
  }
  /** Down only once it would have alerted, so one lost packet does not worry visitors. */
  const stateOf = (c: { id: number; paused: number; retries: number }) =>
    (c.paused ? 'paused' : !last.has(c.id) ? 'waiting' : (failures.get(c.id) ?? 0) > c.retries ? 'down' : 'up')

  return {
    checks,
    /** For anyone, without a login: only checks marked public, and never their address or what went wrong. */
    async publicStatus() {
      if (!publicHistory || Date.now() - publicHistory.readAt > STATUS_CACHE_MS) {
        const rows = readPublic()
        rows.catch(() => { publicHistory = undefined })
        publicHistory = { readAt: Date.now(), rows }
      }
      const { at, checks: shown } = await publicHistory.rows
      return { at, checks: shown.map(c => ({ name: c.name, state: stateOf(c), uptime: c.uptime, days: c.days })) }
    },
    /** At most about 360 points. MIN(ok): a point covering several checks is bad when any of them failed. */
    async history(id: number, { from, to }: Span) {
      await db.flush()
      return db.all(`SELECT MAX(at) AS at, ROUND(AVG(latency)) AS latency, MIN(ok) AS ok FROM check_samples
      WHERE check_id = ? AND at BETWEEN ? AND ? GROUP BY at / CAST(? AS BIGINT) ORDER BY 1`, id, from, to, Math.max(1, Math.floor((to - from) / 360)))
    },
    close() {
      closed = true
      clearInterval(timer)
    },
  }
}
