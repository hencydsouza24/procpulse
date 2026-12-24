// Numbers apps report through OpenTelemetry, kept per minute.
import type { Span } from '../../config/ranges.ts'
import type { Db } from '../db/db.service.ts'
import { every } from '../db/every.ts'
import { axis } from '../store/store.service.ts'
import type { Point } from './otlp.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** A label holding something like a user ID would otherwise grow without end. */
const MAX_SERIES = 200
/** Older numbers say nothing about how an app is doing now. */
const FRESH_MS = 5 * MINUTE
/** How long a running total is remembered after its last report. */
const FORGET_MS = 2 * DAY

type Series = { id: number; service: string; name: string; unit: string; kind: 'value' | 'rate'; labels: string; latest: number }

export async function createMetricService(db: Db, { retentionDays = 30 } = {}) {
  const startedAt = Date.now()
  const totals = new Map<string, { value: number; count: number; seen: number }>()
  const full = new Set<string>()
  /** The series of each service, by name and labels, so that a point need not look its series up. */
  const known = new Map<string, Map<string, number>>()
  const learn = (service: string, name: string, labels: string, id: number) => {
    const own = known.get(service) ?? new Map<string, number>()
    known.set(service, own.set(JSON.stringify([name, labels]), id))
  }

  type Found = { p: Point; name: string; unit: string; kind: Series['kind']; total: number; n: number }
  const record = async ({ p, name, unit, kind, total, n }: Found) => {
    let id = known.get(p.service)?.get(JSON.stringify([name, p.labels]))
    if (id === undefined) {
      if ((known.get(p.service)?.size ?? 0) >= MAX_SERIES) return void full.add(p.service)
      // It exists already when two reports with the same new series arrive together.
      const added = await db.get<{ id: number }>(`INSERT INTO metric_series (service, name, unit, kind, labels) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (service, name, labels) DO UPDATE SET unit = excluded.unit RETURNING id`, p.service, name, unit, kind, p.labels)
      id = added!.id
      learn(p.service, name, p.labels, id)
    }
    db.add('metric_points', { series: id, at: Math.floor(p.at / MINUTE) * MINUTE }, { total, n })
  }
  /** What was added since the last report, or undefined when that cannot be known. */
  const added = ({ running, value, count }: Point) => {
    if (!running) return { value, count }
    const now = Date.now()
    const before = totals.get(running.key)
    totals.set(running.key, { value, count, seen: now })
    // Everything in a total that began while Procpulse was listening is new.
    if (!before) return running.start >= startedAt && now - running.start < FORGET_MS ? { value, count } : undefined
    if (value < before.value || count < before.count) return
    return { value: value - before.value, count: count - before.count }
  }

  const prune = async () => {
    const cutoff = Math.floor(Date.now() - retentionDays * DAY)
    await db.flush()
    for (const { id } of await db.all<{ id: number }>('SELECT id FROM metric_series')) await db.run('DELETE FROM metric_points WHERE series = ? AND at < ?', id, cutoff)
    await db.run('DELETE FROM metric_series WHERE NOT EXISTS (SELECT 1 FROM metric_points WHERE series = metric_series.id)')
    const left = await db.all<Series>('SELECT id, service, name, labels FROM metric_series')
    known.clear()
    for (const s of left) learn(s.service, s.name, s.labels, s.id)
    for (const [key, t] of totals) if (Date.now() - t.seen > FORGET_MS) totals.delete(key)
    full.clear()
  }
  await prune()

  return {
    async add(points: Point[]) {
      // Running totals are compared before anything waits, so reports that arrive together keep their order.
      const found = points.flatMap((p): Found[] => {
        if (p.kind === 'gauge') return [{ p, name: p.name, unit: p.unit, kind: 'value', total: p.value, n: 1 }]
        const fresh = added(p)
        if (!fresh) return []
        if (p.kind === 'counter') return [{ p, name: p.name, unit: p.unit, kind: 'rate', total: fresh.value, n: 1 }]
        // shortcut: only the average of a histogram; add percentiles from its buckets when someone needs them.
        const count: Found = { p, name: `${p.name} (count)`, unit: '', kind: 'rate', total: fresh.count, n: 1 }
        return fresh.count > 0 ? [{ p, name: p.name, unit: p.unit, kind: 'value', total: fresh.value, n: fresh.count }, count] : [count]
      })
      for (const f of found) await record(f)
    },
    async list() {
      await db.flush()
      const series = await db.all<Series>(`SELECT s.*, (SELECT CASE s.kind WHEN 'rate' THEN total ELSE total / n END FROM metric_points WHERE series = s.id ORDER BY at DESC LIMIT 1) AS latest
        FROM metric_series s ORDER BY service, name, labels`)
      return { services: [...new Set(series.map(s => s.service))].map(name => ({ name, isFull: full.has(name) })), series }
    },
    /** Each series on a shared axis of 60 steps. null means nothing was reported then. */
    async read(ids: number[], span: Span) {
      await db.flush()
      const { bucket, first, start, end, at } = axis(span)
      // A rate is per minute, and there is one row for each minute that reported.
      const values = await Promise.all(ids.map(async id => {
        const rows = await db.all<{ step: number; value: number }>(`SELECT at / CAST(? AS BIGINT) AS step, SUM(total) / CASE (SELECT kind FROM metric_series WHERE id = ?) WHEN 'rate' THEN COUNT(*) ELSE SUM(n) END AS value
          FROM metric_points WHERE series = ? AND at BETWEEN ? AND ? GROUP BY step`, bucket, id, id, start, end)
        const line: (number | null)[] = at.map(() => null)
        for (const r of rows) line[r.step - first] = r.value
        return line
      }))
      return { at, ids, values }
    },
    /** Each series of a metric with its last full minute; one still running would make every rate look low. */
    async lastMinute(name: string) {
      await db.flush()
      const now = Math.floor(Date.now() / MINUTE) * MINUTE
      return db.all<Pick<Series, 'id' | 'service' | 'labels' | 'kind'> & { value: number }>(`SELECT s.id, s.service, s.labels, s.kind, CASE s.kind WHEN 'rate' THEN p.total ELSE p.total / p.n END AS value FROM metric_series s
        JOIN metric_points p ON p.series = s.id AND p.at = (SELECT MAX(at) FROM metric_points WHERE series = s.id AND at < ? AND at >= ?) WHERE s.name = ?`,
        now, now - FRESH_MS, name)
    },
    /** How to write the numbers of one series. */
    async describe(id: number) {
      const s = await db.get<Pick<Series, 'unit' | 'kind'>>('SELECT unit, kind FROM metric_series WHERE id = ?', id)
      return { unit: s?.unit ?? '', isRate: s?.kind === 'rate' }
    },
    close: every(60 * MINUTE, prune),
  }
}
export type MetricService = Awaited<ReturnType<typeof createMetricService>>
