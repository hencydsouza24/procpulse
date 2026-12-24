// Samples, events, logs and profiles.
import { createHash } from 'node:crypto'
import type { Span } from '../../config/ranges.ts'
import type { Db } from '../db/db.service.ts'
import { every } from '../db/every.ts'

export type Metrics = Record<string, number>
export type Sample = { at: number; cpu: number; memory: number; restarts: number; metrics: Metrics }
export type EventType = 'event' | 'exception' | 'action' | 'alert'
export type Event = { at: number; server: string; process: string; processId: number; type: EventType; message: string; stack?: string }
export type LogLine = { id: number; at: number; server: string; process: string; processId: number; stream: string; line: string }

const DAY = 24 * 60 * 60 * 1000
const MINUTE = 60_000
const TREND_POINTS = 60

/** Cuts a span into 60 equal steps, for charts that share one time axis. */
export function axis({ from, to }: Span) {
  const bucket = Math.max(MINUTE, Math.floor((to - from) / TREND_POINTS))
  const first = Math.floor(to / bucket) - TREND_POINTS + 1
  return { bucket, first, start: first * bucket, end: (first + TREND_POINTS) * bucket - 1, at: Array.from({ length: TREND_POINTS }, (_, i) => (first + i) * bucket) }
}

export async function createStore(db: Db, { retentionDays = 30, maxLogs = 1_000_000 } = {}) {
  const minute = (at: number) => Math.floor(at / MINUTE) * MINUTE
  const eventColumns = 'at, server, process, pid AS processId, type, message, stack'
  const event = (row: any): Event => ({ ...row, stack: row.stack ?? undefined })
  const watchers: ((e: Event) => void)[] = []

  const prune = async () => {
    const cutoff = Math.floor(Date.now() - retentionDays * DAY)
    for (const table of ['samples', 'events', 'logs', 'profiles', 'process_minutes', 'host_minutes', 'log_minutes', 'check_samples']) await db.run(`DELETE FROM ${table} WHERE at < ?`, cutoff)
    await db.run('DELETE FROM logs WHERE id <= (SELECT MAX(id) FROM logs) - ?', maxLogs)
  }
  await prune()
  const stopPruning = every(60 * MINUTE, prune)

  return {
    db,
    addSample(server: string, pid: number, name: string, s: Sample, online: boolean) {
      db.insert('samples', { server, pid, name, at: s.at, cpu: s.cpu, memory: s.memory, restarts: s.restarts, metrics: JSON.stringify(s.metrics) })
      db.add('process_minutes', { at: minute(s.at), server, pid, name }, { cpu: s.cpu, memory: s.memory, online: Number(online), n: 1 })
    },
    /** Memory and disk are percentages. */
    addHostSample(server: string, cpu: number, memory: number, disk: number) {
      db.add('host_minutes', { at: minute(Date.now()), server }, { cpu, memory, disk, n: 1 })
    },
    /** Everything over a range, each series the same 60 steps long. null means nothing was reported then. */
    async trends(span: Span) {
      await db.flush()
      const { bucket, first, start, end, at } = axis(span)
      // Without the cast SQLite divides as decimals and nothing is grouped.
      const step = 'at / CAST(? AS BIGINT) AS step'
      const rows = (sql: string) => db.all(sql, bucket, start, end)
      const series = <T>(empty: T) => Array.from({ length: TREND_POINTS }, () => empty)
      const round = (v: number) => Math.round(v * 10) / 10

      type Trend = { server: string; id: number; name: string; cpu: (number | null)[]; memory: (number | null)[]; online: (number | null)[]; uptime: number }
      const processes = new Map<string, Trend & { up: number; seen: number }>()
      for (const r of await rows(`SELECT server, pid, name, ${step}, SUM(cpu) AS cpu, SUM(memory) AS memory, SUM(online) AS online, SUM(n) AS n
        FROM process_minutes WHERE at BETWEEN ? AND ? GROUP BY server, name, pid, step ORDER BY server, name, pid`)) {
        const key = `${r.server}/${r.pid}/${r.name}`
        const p = processes.get(key) ?? { server: r.server, id: r.pid, name: r.name, cpu: series(null), memory: series(null), online: series(null), uptime: 0, up: 0, seen: 0 } as Trend & { up: number; seen: number }
        processes.set(key, p)
        const i = r.step - first
        p.cpu[i] = round(r.cpu / r.n)
        p.memory[i] = Math.round(r.memory / r.n)
        p.online[i] = r.online / r.n
        p.up += r.online
        p.seen += r.n
      }
      const hosts = new Map<string, { server: string; cpu: (number | null)[]; memory: (number | null)[]; disk: (number | null)[] }>()
      for (const r of await rows(`SELECT server, ${step}, SUM(cpu) / SUM(n) AS cpu, SUM(memory) / SUM(n) AS memory, SUM(disk) / SUM(n) AS disk
        FROM host_minutes WHERE at BETWEEN ? AND ? GROUP BY server, step`)) {
        const h = hosts.get(r.server) ?? { server: r.server, cpu: series(null), memory: series(null), disk: series(null) }
        hosts.set(r.server, h)
        for (const field of ['cpu', 'memory', 'disk'] as const) h[field][r.step - first] = round(r[field])
      }
      const counts = (found: any[], name: string) => {
        const result = series(0)
        for (const r of found) if (r.kind === name && result[r.step - first] !== undefined) result[r.step - first] = r.n
        return result
      }
      // PM2 reports 'online' each time an app starts, whether by hand, deploy or crash.
      const events = await rows(`SELECT ${step}, CASE type WHEN 'exception' THEN 'exception' ELSE 'start' END AS kind, COUNT(*) AS n FROM events
        WHERE at BETWEEN ? AND ? AND (type = 'exception' OR (type = 'event' AND message = 'online')) GROUP BY step, kind`)
      const logs = await rows(`SELECT ${step}, stream AS kind, SUM(n) AS n FROM log_minutes WHERE at BETWEEN ? AND ? GROUP BY step, kind`)
      return {
        at,
        processes: [...processes.values()].map(({ up, seen, ...p }) => ({ ...p, uptime: up / seen })),
        hosts: [...hosts.values()],
        exceptions: counts(events, 'exception'),
        starts: counts(events, 'start'),
        out: counts(logs, 'out'),
        err: counts(logs, 'err'),
      }
    },
    /**
     * Process metrics on a shared axis of 60 steps. null means nothing was reported then.
     * shortcut: restarts and custom metrics scan raw samples, add them to process_minutes if 30 days gets slow.
     */
    series(span: Span) {
      const { bucket, first, start, end, at } = axis(span)
      const place = (rows: any[], value: (row: any) => unknown) => {
        const values: (number | null)[] = Array.from({ length: TREND_POINTS }, () => null)
        for (const r of rows) values[r.step - first] = (value(r) as number | undefined) ?? null
        return values
      }
      const usage = (server: string, pid: number, name: string) =>
        db.all(`SELECT at / CAST(? AS BIGINT) AS step, SUM(cpu) / SUM(n) AS cpu, SUM(memory) / SUM(n) AS memory FROM process_minutes
          WHERE at BETWEEN ? AND ? AND server = ? AND pid = ? AND name = ? GROUP BY step`, bucket, start, end, server, pid, name)
      const samples = async (server: string, pid: number, name: string) =>
        (await db.all(`SELECT at / CAST(? AS BIGINT) AS step, MAX(at) AS at, ${db.newest('restarts')} AS restarts, ${db.newest('metrics')} AS metrics FROM samples
          WHERE at BETWEEN ? AND ? AND server = ? AND pid = ? AND name = ? GROUP BY step`, bucket, start, end, server, pid, name))
          .map((r: any) => ({ ...r, metrics: JSON.parse(r.metrics) as Metrics }))
      return {
        at,
        async read(server: string, pid: number, name: string, metric: string) {
          if (metric === 'cpu' || metric === 'memory') return place(await usage(server, pid, name), r => r[metric])
          return place(await samples(server, pid, name), r => (metric === 'restarts' ? r.restarts : r.metrics[metric.slice('custom:'.length)]))
        },
        /** Everything one process reported, by the same metric names. */
        async readAll(server: string, pid: number, name: string) {
          const [used, seen] = await Promise.all([usage(server, pid, name), samples(server, pid, name)])
          const names = [...new Set(seen.flatMap(r => Object.keys(r.metrics)))].sort()
          return new Map([
            ['cpu', place(used, r => r.cpu)],
            ['memory', place(used, r => r.memory)],
            ['restarts', place(seen, r => r.restarts)],
            ...names.map(m => [`custom:${m}`, place(seen, r => r.metrics[m])] as const),
          ])
        },
      }
    },
    /** At most about 360 points, however long the span. */
    async history(server: string, pid: number, name: string, { from, to }: Span): Promise<Sample[]> {
      await db.flush()
      const bucket = Math.max(1, Math.floor((to - from) / 360))
      const rows = await db.all(`SELECT MAX(at) AS at, ROUND(CAST(AVG(cpu) AS NUMERIC), 1) AS cpu, ROUND(AVG(memory)) AS memory, MAX(restarts) AS restarts, ${db.newest('metrics')} AS metrics
        FROM samples WHERE server = ? AND pid = ? AND name = ? AND at BETWEEN ? AND ? GROUP BY at / CAST(? AS BIGINT) ORDER BY 1`,
        server, pid, name, from, to, bucket)
      return rows.map((r: any) => ({ ...r, metrics: JSON.parse(r.metrics) }))
    },
    /** Exceptions in the last hour, day and week, by app name. */
    async exceptionCounts() {
      const ago = (hours: number) => Date.now() - hours * 60 * MINUTE
      const rows = await db.all(`SELECT process, SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END) AS hour, SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END) AS day, COUNT(*) AS week FROM events
        WHERE type = 'exception' AND at >= ? GROUP BY process`, ago(1), ago(24), ago(24 * 7))
      return new Map(rows.map(({ process, ...counts }) => [process as string, counts as { hour: number; day: number; week: number }]))
    },
    /** Deletes everything recorded about one server. */
    async removeServer(server: string) {
      await db.flush()
      for (const table of ['samples', 'events', 'logs', 'profiles', 'process_minutes', 'host_minutes']) await db.run(`DELETE FROM ${table} WHERE server = ?`, server)
    },

    addEvent(e: Event) {
      const frame = e.stack?.split('\n').find(line => line.trim().startsWith('at '))?.trim() ?? ''
      const fingerprint = e.type === 'exception'
        ? createHash('sha1').update([e.process, e.message.replace(/\d+/g, 'N'), frame].join('|')).digest('hex').slice(0, 16)
        : null
      db.insert('events', { at: Math.round(e.at), server: e.server, process: e.process, pid: e.processId, type: e.type, message: e.message, stack: e.stack ?? null, fingerprint })
      for (const watch of watchers) watch(e)
    },
    /** Calls back for every event from now on. */
    onEvent: (watch: (e: Event) => void) => void watchers.push(watch),
    async events(limit = 200, filter?: { server: string; pid: number }): Promise<Event[]> {
      await db.flush()
      const where = filter ? 'WHERE server = ? AND pid = ?' : ''
      const args = filter ? [filter.server, filter.pid] : []
      return (await db.all(`SELECT ${eventColumns} FROM events ${where} ORDER BY rowid DESC LIMIT ?`, ...args, limit)).map(event)
    },
    /** Exceptions grouped by process, message shape and top stack frame. */
    async issues() {
      await db.flush()
      const newest = ['server', 'process', 'pid', 'message', 'stack'].map(c => `${db.newest(c)} AS ${c === 'pid' ? 'processId' : c}`)
      return db.all(`SELECT fingerprint, COUNT(*) AS count, MIN(at) AS first, MAX(at) AS last, ${newest}
        FROM events WHERE type = 'exception' GROUP BY fingerprint ORDER BY last DESC LIMIT 200`)
    },

    addLog(line: Omit<LogLine, 'id'>) {
      const at = Math.round(line.at)
      db.insert('logs', { at, server: line.server, process: line.process, pid: line.processId, stream: line.stream, line: line.line })
      db.add('log_minutes', { at: minute(at), stream: line.stream }, { n: 1 })
    },
    async logs({ server, pid, search, after, until, limit = 200 }: { server?: string; pid?: number; search?: string; after?: number; until?: number; limit?: number }): Promise<LogLine[]> {
      await db.flush()
      const where: string[] = []
      const args: (string | number)[] = []
      if (server) { where.push('server = ?'); args.push(server) }
      if (pid !== undefined) { where.push('pid = ?'); args.push(pid) }
      if (after) { where.push('id > ?'); args.push(after) }
      if (until) { where.push('at <= ?'); args.push(until) }
      if (search) { where.push("line LIKE ? ESCAPE '!'"); args.push(`%${search.replace(/[!%_]/g, '!$&')}%`) }
      const rows = await db.all<LogLine>(`SELECT id, at, server, process, pid AS processId, stream, line FROM logs
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, ...args, Math.min(Math.max(Math.trunc(limit), 1), 1000))
      return rows.reverse()
    },

    addProfile(server: string, process: string, type: string, data: string) {
      db.insert('profiles', { at: Date.now(), server, process, type, data })
    },
    removeProfile: (id: number) => db.run('DELETE FROM profiles WHERE id = ?', id),
    // OCTET_LENGTH reads only the row's header; LENGTH would load every profile.
    async profiles() {
      await db.flush()
      return db.all('SELECT id, at, server, process, type, OCTET_LENGTH(data) AS size FROM profiles ORDER BY id DESC LIMIT 100')
    },
    profile: (id: number) => db.get<{ type: string; process: string; data: string }>('SELECT type, process, data FROM profiles WHERE id = ?', id),

    close: stopPruning,
  }
}
export type Store = Awaited<ReturnType<typeof createStore>>
