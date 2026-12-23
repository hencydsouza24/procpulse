// Where time goes: timings of every request, and the full steps of the ones worth looking at.
import type { Span as TimeSpan } from '../../config/ranges.ts'
import type { Store } from '../store/store.service.ts'
import type { Span } from './otlp.ts'

const DAY = 24 * 60 * 60 * 1000
const BUCKET = 10 * 60_000
const SLOW_MS = 1000
/** Of the requests that are neither slow nor failed, one in this many is kept. */
const SAMPLE = 50
const KEEP_DAYS = 7
const MAX_TRACES = 20_000
const MAX_SPANS = 500
const MAX_WAITING = 50_000
/** A long request sends its first steps well before it ends. */
const ROOT_WAIT_MS = 5 * 60_000
// Durations are counted in steps that each grow by a fifth, so a percentile is within about 10%.
const GROWTH = Math.log(1.2)

type Step = Pick<Span, 'id' | 'parentId' | 'service' | 'kind' | 'name' | 'duration' | 'failed' | 'status'> & { start: number }
type Waiting = { spans: Span[]; seen: number; hasRoot: boolean; total: number }
const isServed = (s: Span) => s.kind === 'request' || s.kind === 'job'
const isRoot = (s: Span) => !s.parentId || isServed(s)
const isSampled = (traceId: string) => parseInt(traceId.slice(-4), 16) % SAMPLE === 0

export function createTraceService({ db }: Store, { retentionDays = 30, settleMs = 10_000 } = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS operations (at INTEGER, service TEXT, kind TEXT, name TEXT, step INTEGER, n INTEGER, failed INTEGER, total REAL, PRIMARY KEY (at, service, kind, name, step)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS traces (id TEXT PRIMARY KEY, at INTEGER, service TEXT, name TEXT, duration REAL, failed INTEGER, steps INTEGER, spans TEXT);
    CREATE INDEX IF NOT EXISTS traces_at ON traces (at);
  `)
  const count = db.prepare(`INSERT INTO operations VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT DO UPDATE SET n = n + 1, failed = failed + excluded.failed, total = total + excluded.total`)
  const stored = db.prepare('SELECT spans FROM traces WHERE id = ?')
  const save = db.prepare('INSERT OR REPLACE INTO traces VALUES (?, ?, ?, ?, ?, ?, ?, ?)')

  const waiting = new Map<string, Waiting>()
  let held = 0

  const finish = (traceId: string) => {
    const { spans, total } = waiting.get(traceId)!
    waiting.delete(traceId)
    held -= spans.length
    const before = stored.get(traceId) as { spans: string } | undefined
    if (before) spans.unshift(...(JSON.parse(before.spans) as Step[]).map(({ start, ...s }) => ({ ...s, traceId, at: start })))
    const ids = new Set(spans.map(s => s.id))
    const tops = spans.filter(s => !ids.has(s.parentId)).sort((a, b) => a.at - b.at)
    // A call from another traced program sits above the request it made; the request is what people look for.
    const main = tops.find(isServed) ?? spans.filter(isServed).sort((a, b) => a.at - b.at)[0] ?? tops[0] ?? spans[0]
    const failed = main.failed || spans.some(s => s.kind === 'request' && s.failed)
    if (!before && !failed && main.duration < SLOW_MS && !isSampled(traceId)) return
    const steps = spans.slice(0, MAX_SPANS).map(({ traceId: _, at, ...s }): Step => ({ ...s, start: at }))
    save.run(traceId, Math.round(main.at), main.service, main.name, main.duration, Number(failed), Math.max(total, steps.length), JSON.stringify(steps))
  }
  const settle = () => {
    const now = Date.now()
    for (const [id, t] of waiting) if (now - t.seen >= (t.hasRoot ? settleMs : ROOT_WAIT_MS)) finish(id)
  }
  const prune = () => {
    db.prepare('DELETE FROM operations WHERE at < ?').run(Date.now() - retentionDays * DAY)
    db.prepare('DELETE FROM traces WHERE at < ?').run(Date.now() - Math.min(KEEP_DAYS, retentionDays) * DAY)
    db.prepare('DELETE FROM traces WHERE at < (SELECT at FROM traces ORDER BY at DESC LIMIT 1 OFFSET ?)').run(MAX_TRACES)
  }
  prune()
  const timers = [setInterval(settle, Math.min(settleMs, 1000)), setInterval(prune, 60 * 60 * 1000)]

  return {
    add(spans: Span[]) {
      db.exec('BEGIN')
      try {
        for (const s of spans) {
          if (s.kind !== 'other') count.run(Math.floor(s.at / BUCKET) * BUCKET, s.service, s.kind, s.name, Math.round(Math.log(Math.max(s.duration, 0.01)) / GROWTH), Number(s.failed), s.duration)
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      for (const s of spans) {
        const t = waiting.get(s.traceId) ?? { spans: [], seen: 0, hasRoot: false, total: 0 }
        waiting.set(s.traceId, t)
        t.seen = Date.now()
        t.hasRoot ||= isRoot(s)
        t.total++
        // The request itself comes last, and is the one step that must not be lost.
        if (t.spans.length >= MAX_SPANS && !isRoot(s)) continue
        t.spans.push(s)
        held++
      }
      while (held > MAX_WAITING) finish(waiting.keys().next().value!)
    },

    /** Requests, jobs and what they wait on, the most total time first. */
    operations({ from, to }: TimeSpan, service?: string) {
      const rows = db.prepare(`SELECT service, kind, name, step, SUM(n) AS n, SUM(failed) AS failed, SUM(total) AS total FROM operations
        WHERE at BETWEEN ? AND ? GROUP BY service, kind, name, step ORDER BY service, kind, name, step`).all(from - BUCKET, to) as any[]
      const found = new Map<string, { service: string; kind: string; name: string; count: number; failed: number; total: number; steps: [number, number][] }>()
      for (const r of rows) {
        if (service && r.service !== service) continue
        const key = JSON.stringify([r.service, r.kind, r.name])
        const o = found.get(key) ?? { service: r.service, kind: r.kind, name: r.name, count: 0, failed: 0, total: 0, steps: [] as [number, number][] }
        found.set(key, o)
        o.count += r.n
        o.failed += r.failed
        o.total += r.total
        o.steps.push([r.step, r.n])
      }
      const operations = [...found.values()].sort((a, b) => b.total - a.total).slice(0, 300).map(({ steps, ...o }) => {
        let left = o.count * 0.95
        const p95 = steps.find(([, n]) => (left -= n) <= 0) ?? steps.at(-1)!
        return { ...o, mean: o.total / o.count, p95: Math.exp(p95[0] * GROWTH) }
      })
      return { services: [...new Set(rows.map(r => r.service as string))], operations }
    },
    /** With `ids`, whichever of those were kept, from any time. */
    list({ from, to }: TimeSpan, { service, name, show, ids }: { service?: string; name?: string; show?: string; ids?: string[] }) {
      const where = [ids ? 'id IN (SELECT value FROM json_each(?))' : 'at BETWEEN ? AND ?']
      const args: (string | number)[] = ids ? [JSON.stringify(ids)] : [from, to]
      if (service) { where.push('service = ?'); args.push(service) }
      if (name) { where.push('name = ?'); args.push(name) }
      if (show === 'failed') where.push('failed = 1')
      return db.prepare(`SELECT id, at, service, name, duration, failed, steps FROM traces WHERE ${where.join(' AND ')}
        ORDER BY ${show === 'slowest' ? 'duration' : 'at'} DESC LIMIT 100`).all(...args).map((r: any) => ({ ...r, failed: Boolean(r.failed) }))
    },
    /** One request with its steps; their start counts from the start of the first. */
    read(id: string) {
      const row = db.prepare('SELECT * FROM traces WHERE id = ?').get(id) as any
      if (!row) return
      const spans = JSON.parse(row.spans) as Step[]
      const first = Math.min(...spans.map(s => s.start))
      return { ...row, failed: Boolean(row.failed), spans: spans.map(s => ({ ...s, start: s.start - first })) }
    },
    /** Must run before the database closes: it stores what is still waiting. */
    close() {
      timers.forEach(clearInterval)
      for (const id of [...waiting.keys()]) finish(id)
    },
  }
}
export type TraceService = ReturnType<typeof createTraceService>
