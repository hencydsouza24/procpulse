// Where time goes: timings of every request, and the full steps of the ones worth looking at.
import type { Span as TimeSpan } from '../../config/ranges.ts'
import type { Db } from '../db/db.service.ts'
import { every } from '../db/every.ts'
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
/** How many requests one query looks up. */
const MAX_IDS = 500
/** A long request sends its first steps well before it ends. */
const ROOT_WAIT_MS = 5 * 60_000
// Durations are counted in steps that each grow by a fifth, so a percentile is within about 10%.
const GROWTH = Math.log(1.2)

type Step = Pick<Span, 'id' | 'parentId' | 'service' | 'kind' | 'name' | 'duration' | 'failed' | 'status'> & { start: number }
type Waiting = { spans: Span[]; seen: number; hasRoot: boolean; total: number }
const isServed = (s: Span) => s.kind === 'request' || s.kind === 'job'
const isRoot = (s: Span) => !s.parentId || isServed(s)
/** An outgoing call is named after its method and host. */
const hostOf = (name: string) => name.slice(name.indexOf(' ') + 1)
const isSampled = (traceId: string) => parseInt(traceId.slice(-4), 16) % SAMPLE === 0

type Row = { service: string; kind: string; name: string; step: number; n: number; failed: number; total: number }
/** Adds up the timings that share a key, with their average and 95th percentile. Rows without a key are left out. */
function summarize(rows: Row[], keyOf: (row: Row) => string | undefined) {
  const groups = new Map<string, Row[]>()
  for (const row of rows) {
    const key = keyOf(row)
    if (key === undefined) continue
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return new Map([...groups].map(([key, group]) => {
    const sum = (field: 'n' | 'failed' | 'total') => group.reduce((all, r) => all + r[field], 0)
    const [count, total] = [sum('n'), sum('total')]
    const steps = [...group].sort((a, b) => a.step - b.step)
    let left = count * 0.95
    const p95 = steps.find(r => (left -= r.n) <= 0) ?? steps.at(-1)!
    return [key, { first: group[0], count, failed: sum('failed'), total, mean: total / count, p95: Math.exp(p95.step * GROWTH) }]
  }))
}

export async function createTraceService(db: Db, { retentionDays = 30, settleMs = 10_000 } = {}) {
  const timings = async (from: number, to: number) => {
    await db.flush()
    return db.all<Row>(`SELECT service, kind, name, step, SUM(n) AS n, SUM(failed) AS failed, SUM(total) AS total FROM operations
      WHERE at BETWEEN ? AND ? GROUP BY service, kind, name, step`, from - BUCKET, to)
  }

  const waiting = new Map<string, Waiting>()
  let held = 0

  const take = (id: string) => {
    const found = waiting.get(id)
    if (found) held -= found.spans.length
    waiting.delete(id)
    return found
  }
  /** Stores what is worth keeping of these requests, together with steps that were stored earlier. */
  const finish = async (ids: string[]) => {
    await db.flush()
    for (let i = 0; i < ids.length; i += MAX_IDS) {
      const part = ids.slice(i, i + MAX_IDS)
      const stored = await db.all<{ id: string; spans: string }>(`SELECT id, spans FROM traces WHERE id IN (${part.map(() => '?')})`, ...part)
      const before = new Map(stored.map(r => [r.id, JSON.parse(r.spans) as Step[]]))
      // Taken only now, so nothing is lost when the database does not answer.
      for (const id of part) {
        const found = take(id)
        if (found) keep(id, found.spans, found.total, before.get(id))
      }
    }
  }
  const keep = (traceId: string, spans: Span[], total: number, before?: Step[]) => {
    if (before) spans.unshift(...before.map(({ start, ...s }) => ({ ...s, traceId, at: start })))
    const byId = new Map(spans.map(s => [s.id, s]))
    for (const s of spans) {
      const caller = s.kind === 'request' ? byId.get(s.parentId) : undefined
      if (caller?.kind === 'external') db.replace('answered_by', { caller: caller.service, host: hostOf(caller.name), service: s.service }, { at: Date.now() })
    }
    const tops = spans.filter(s => !byId.has(s.parentId)).sort((a, b) => a.at - b.at)
    // A call from another traced program sits above the request it made; the request is what people look for.
    const main = tops.find(isServed) ?? spans.filter(isServed).sort((a, b) => a.at - b.at)[0] ?? tops[0] ?? spans[0]
    const failed = main.failed || spans.some(s => s.kind === 'request' && s.failed)
    if (!before && !failed && main.duration < SLOW_MS && !isSampled(traceId)) return
    const steps = spans.slice(0, MAX_SPANS).map(({ traceId: _, at, ...s }): Step => ({ ...s, start: at }))
    db.replace('traces', { id: traceId }, {
      at: Math.round(main.at), service: main.service, name: main.name, duration: main.duration, failed: Number(failed), steps: Math.max(total, steps.length), spans: JSON.stringify(steps),
    })
  }
  const settle = () => {
    const now = Date.now()
    const settled = [...waiting].filter(([, t]) => now - t.seen >= (t.hasRoot ? settleMs : ROOT_WAIT_MS)).map(([id]) => id)
    if (settled.length) return finish(settled)
  }
  const prune = async () => {
    const before = (days: number) => Math.floor(Date.now() - days * DAY)
    await db.run('DELETE FROM operations WHERE at < ?', before(retentionDays))
    await db.run('DELETE FROM answered_by WHERE at < ?', before(retentionDays))
    await db.run('DELETE FROM traces WHERE at < ?', before(Math.min(KEEP_DAYS, retentionDays)))
    await db.run('DELETE FROM traces WHERE at < (SELECT at FROM traces ORDER BY at DESC LIMIT 1 OFFSET ?)', MAX_TRACES)
  }
  await prune()
  const stops = [every(Math.min(settleMs, 1000), settle), every(60 * 60 * 1000, prune)]

  return {
    async add(spans: Span[]) {
      for (const s of spans) {
        if (s.kind === 'other') continue
        const step = Math.round(Math.log(Math.max(s.duration, 0.01)) / GROWTH)
        db.add('operations', { at: Math.floor(s.at / BUCKET) * BUCKET, service: s.service, kind: s.kind, name: s.name, step }, { n: 1, failed: Number(s.failed), total: s.duration })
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
      while (held > MAX_WAITING) {
        const oldest = waiting.keys().next().value!
        await finish([oldest]).catch(() => take(oldest))
      }
    },

    /** Requests, jobs and what they wait on, the most total time first. */
    async operations({ from, to }: TimeSpan, service?: string) {
      const rows = await timings(from, to)
      const operations = [...summarize(service ? rows.filter(r => r.service === service) : rows,r => JSON.stringify([r.service, r.kind, r.name])).values()]
        .sort((a, b) => b.total - a.total).slice(0, 300).map(({ first: { service, kind, name }, ...sums }) => ({ service, kind, name, ...sums }))
      return { services: [...new Set(rows.map(r => r.service))], operations }
    },
    /** Which app calls which app, database and outside service. */
    async map({ from, to }: TimeSpan) {
      const rows = await timings(from, to)
      const answers = new Map<string, string[]>()
      for (const a of await db.all<{ caller: string; host: string; service: string }>('SELECT caller, host, service FROM answered_by')) {
        const key = JSON.stringify([a.caller, a.host])
        answers.set(key, [...(answers.get(key) ?? []), a.service])
      }
      // Mongoose reports every query, and so does the driver below it.
      const usesDriver = new Set(rows.filter(r => r.kind === 'database' && r.name.startsWith('mongodb ')).map(r => r.service))
      const targetOf = (r: Row) => {
        if (r.kind === 'database') {
          const system = r.name.split(' ')[0]
          return system === 'mongoose' && usesDriver.has(r.service) ? undefined : `database ${system}`
        }
        if (r.kind !== 'external') return
        const host = hostOf(r.name)
        const apps = answers.get(JSON.stringify([r.service, host])) ?? []
        // shortcut: an address that several apps answer (a gateway) stays an outside service; split it when someone runs one.
        if (apps.length !== 1) return `external ${host}`
        return apps[0] === r.service ? undefined : `app ${apps[0]}`
      }
      const edges = [...summarize(rows, r => {
        const target = targetOf(r)
        return target && JSON.stringify([`app ${r.service}`, target])
      })].map(([key, { first: _, ...sums }]) => {
        const [from, to] = JSON.parse(key) as [string, string]
        return { from, to, ...sums }
      })
      const served = summarize(rows, r => (r.kind === 'request' || r.kind === 'job' ? `app ${r.service}` : undefined))
      const ids = new Set([...rows.map(r => `app ${r.service}`), ...edges.map(e => e.to)])
      const nodes = [...ids].sort().map(id => {
        const callers = edges.filter(e => e.to === id)
        const own = served.get(id)
        return {
          id, p95: own?.p95,
          count: own?.count ?? callers.reduce((n, e) => n + e.count, 0),
          failed: own?.failed ?? callers.reduce((n, e) => n + e.failed, 0),
        }
      })
      return { nodes, edges }
    },
    /** With `ids`, whichever of those were kept, from any time. */
    async list({ from, to }: TimeSpan, { service, name, show, ids }: { service?: string; name?: string; show?: string; ids?: string[] }) {
      await db.flush()
      const wanted = ids?.slice(0, MAX_IDS)
      const where = [wanted ? `id IN (${wanted.map(() => '?')})` : 'at BETWEEN ? AND ?']
      const args: (string | number)[] = wanted ?? [from, to]
      if (service) { where.push('service = ?'); args.push(service) }
      if (name) { where.push('name = ?'); args.push(name) }
      if (show === 'failed') where.push('failed = 1')
      const rows = await db.all(`SELECT id, at, service, name, duration, failed, steps FROM traces WHERE ${where.join(' AND ')}
        ORDER BY ${show === 'slowest' ? 'duration' : 'at'} DESC LIMIT 100`, ...args)
      return rows.map(r => ({ ...r, failed: Boolean(r.failed) }))
    },
    /** One request with its steps; their start counts from the start of the first. */
    async read(id: string) {
      await db.flush()
      const row = await db.get('SELECT * FROM traces WHERE id = ?', id)
      if (!row) return
      const spans = JSON.parse(row.spans) as Step[]
      const first = Math.min(...spans.map(s => s.start))
      return { ...row, failed: Boolean(row.failed), spans: spans.map(s => ({ ...s, start: s.start - first })) }
    },
    /** Must run before the database closes: it stores what is still waiting. */
    async close() {
      await Promise.all(stops.map(stop => stop()))
      await finish([...waiting.keys()])
    },
  }
}
export type TraceService = Awaited<ReturnType<typeof createTraceService>>
