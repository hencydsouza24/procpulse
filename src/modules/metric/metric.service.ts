// Numbers apps report through OpenTelemetry, kept per minute.
import type { Span } from '../../config/ranges.ts'
import { axis, type Store } from '../store/store.service.ts'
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

export function createMetricService({ db }: Store, { retentionDays = 30 } = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS metric_series (id INTEGER PRIMARY KEY AUTOINCREMENT, service TEXT, name TEXT, unit TEXT, kind TEXT, labels TEXT, UNIQUE (service, name, labels));
    CREATE TABLE IF NOT EXISTS metric_points (series INTEGER, at INTEGER, total REAL, n INTEGER, PRIMARY KEY (series, at)) WITHOUT ROWID;
  `)
  const find = db.prepare('SELECT id FROM metric_series WHERE service = ? AND name = ? AND labels = ?')
  const count = db.prepare('SELECT COUNT(*) AS n FROM metric_series WHERE service = ?')
  const create = db.prepare('INSERT INTO metric_series (service, name, unit, kind, labels) VALUES (?, ?, ?, ?, ?)')
  const addPoint = db.prepare('INSERT INTO metric_points VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET total = total + excluded.total, n = n + excluded.n')

  const startedAt = Date.now()
  const totals = new Map<string, { value: number; count: number; seen: number }>()
  const full = new Set<string>()

  const record = (p: Point, name: string, unit: string, kind: Series['kind'], total: number, n: number) => {
    let id = (find.get(p.service, name, p.labels) as { id: number } | undefined)?.id
    if (id === undefined) {
      if ((count.get(p.service) as { n: number }).n >= MAX_SERIES) return void full.add(p.service)
      id = Number(create.run(p.service, name, unit, kind, p.labels).lastInsertRowid)
    }
    addPoint.run(id, Math.floor(p.at / MINUTE) * MINUTE, total, n)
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

  const prune = () => {
    const cutoff = Date.now() - retentionDays * DAY
    const old = db.prepare('DELETE FROM metric_points WHERE series = ? AND at < ?')
    for (const { id } of db.prepare('SELECT id FROM metric_series').all() as { id: number }[]) old.run(id, cutoff)
    db.exec('DELETE FROM metric_series WHERE NOT EXISTS (SELECT 1 FROM metric_points WHERE series = metric_series.id)')
    for (const [key, t] of totals) if (Date.now() - t.seen > FORGET_MS) totals.delete(key)
    full.clear()
  }
  prune()
  const timer = setInterval(prune, 60 * MINUTE)

  return {
    add(points: Point[]) {
      db.exec('BEGIN')
      try {
        for (const p of points) {
          if (p.kind === 'gauge') { record(p, p.name, p.unit, 'value', p.value, 1); continue }
          const fresh = added(p)
          if (!fresh) continue
          if (p.kind === 'counter') { record(p, p.name, p.unit, 'rate', fresh.value, 1); continue }
          // shortcut: only the average of a histogram; add percentiles from its buckets when someone needs them.
          if (fresh.count > 0) record(p, p.name, p.unit, 'value', fresh.value, fresh.count)
          record(p, `${p.name} (count)`, '', 'rate', fresh.count, 1)
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    list() {
      const series = db.prepare(`SELECT s.*, (SELECT CASE s.kind WHEN 'rate' THEN total ELSE total / n END FROM metric_points WHERE series = s.id ORDER BY at DESC LIMIT 1) AS latest
        FROM metric_series s ORDER BY service, name, labels`).all() as Series[]
      return { services: [...new Set(series.map(s => s.service))].map(name => ({ name, isFull: full.has(name) })), series }
    },
    /** Each series on a shared axis of 60 steps. null means nothing was reported then. */
    read(ids: number[], span: Span) {
      const { bucket, first, start, end, at } = axis(span)
      // A rate is per minute, and there is one row for each minute that reported.
      const rows = db.prepare(`SELECT at / CAST(? AS INTEGER) AS step, SUM(total) / CASE (SELECT kind FROM metric_series WHERE id = series) WHEN 'rate' THEN COUNT(*) ELSE SUM(n) END AS value
        FROM metric_points WHERE series = ? AND at BETWEEN ? AND ? GROUP BY step`)
      const values = ids.map(id => {
        const line: (number | null)[] = at.map(() => null)
        for (const r of rows.all(bucket, id, start, end) as { step: number; value: number }[]) line[r.step - first] = r.value
        return line
      })
      return { at, ids, values }
    },
    /** Each series of a metric with its last full minute; one still running would make every rate look low. */
    lastMinute(name: string) {
      const now = Math.floor(Date.now() / MINUTE) * MINUTE
      return db.prepare(`SELECT s.id, s.service, s.labels, s.kind, CASE s.kind WHEN 'rate' THEN p.total ELSE p.total / p.n END AS value FROM metric_series s
        JOIN metric_points p ON p.series = s.id AND p.at = (SELECT MAX(at) FROM metric_points WHERE series = s.id AND at < ? AND at >= ?) WHERE s.name = ?`)
        .all(now, now - FRESH_MS, name) as (Pick<Series, 'id' | 'service' | 'labels' | 'kind'> & { value: number })[]
    },
    /** How to write the numbers of one series. */
    describe(id: number) {
      const s = db.prepare('SELECT unit, kind FROM metric_series WHERE id = ?').get(id) as Pick<Series, 'unit' | 'kind'> | undefined
      return { unit: s?.unit ?? '', isRate: s?.kind === 'rate' }
    },
    close: () => clearInterval(timer),
  }
}
export type MetricService = ReturnType<typeof createMetricService>
