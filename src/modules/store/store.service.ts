// SQLite storage for samples, events, logs and profiles.
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import type { Span } from '../../config/ranges.ts'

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

export function openStore(path: string, { retentionDays = 30, maxLogs = 1_000_000 } = {}) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS samples (server TEXT, pid INTEGER, name TEXT, at INTEGER, cpu REAL, memory REAL, restarts INTEGER, metrics TEXT);
    CREATE INDEX IF NOT EXISTS samples_key ON samples (server, pid, name, at);
    CREATE TABLE IF NOT EXISTS events (at INTEGER, server TEXT, process TEXT, pid INTEGER, type TEXT, message TEXT, stack TEXT, fingerprint TEXT);
    CREATE INDEX IF NOT EXISTS events_at ON events (at);
    CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, server TEXT, process TEXT, pid INTEGER, stream TEXT, line TEXT);
    CREATE INDEX IF NOT EXISTS logs_key ON logs (server, pid, id);
    -- Per-minute sums, because scanning 30 days of samples takes seconds and blocks the server.
    CREATE TABLE IF NOT EXISTS process_minutes (at INTEGER, server TEXT, pid INTEGER, name TEXT, cpu REAL, memory REAL, online INTEGER, n INTEGER, PRIMARY KEY (at, server, pid, name)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS host_minutes (at INTEGER, server TEXT, cpu REAL, memory REAL, disk REAL, n INTEGER, PRIMARY KEY (at, server)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS log_minutes (at INTEGER, stream TEXT, n INTEGER, PRIMARY KEY (at, stream)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS check_samples (check_id INTEGER, at INTEGER, ok INTEGER, latency REAL);
    CREATE INDEX IF NOT EXISTS check_samples_key ON check_samples (check_id, at);
    CREATE TABLE IF NOT EXISTS profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, server TEXT, process TEXT, type TEXT, data TEXT);
  `)

  const insertSample = db.prepare('INSERT INTO samples VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const minute = (at: number) => Math.floor(at / MINUTE) * MINUTE
  const addProcessMinute = db.prepare(`INSERT INTO process_minutes VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT DO UPDATE SET cpu = cpu + excluded.cpu, memory = memory + excluded.memory, online = online + excluded.online, n = n + 1`)
  const addHostMinute = db.prepare(`INSERT INTO host_minutes VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT DO UPDATE SET cpu = cpu + excluded.cpu, memory = memory + excluded.memory, disk = disk + excluded.disk, n = n + 1`)
  const addLogMinute = db.prepare('INSERT INTO log_minutes VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1')
  const insertEvent = db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const insertLog = db.prepare('INSERT INTO logs (at, server, process, pid, stream, line) VALUES (?, ?, ?, ?, ?, ?)')
  const insertProfile = db.prepare('INSERT INTO profiles (at, server, process, type, data) VALUES (?, ?, ?, ?, ?)')
  const eventColumns = 'at, server, process, pid AS processId, type, message, stack'
  const event = (row: any): Event => ({ ...row, stack: row.stack ?? undefined })

  // Logs can arrive hundreds a second, so they are written in one transaction per tick.
  let queue: Omit<LogLine, 'id'>[] = []
  const flush = () => {
    if (!queue.length) return
    db.exec('BEGIN')
    for (const l of queue) {
      insertLog.run(l.at, l.server, l.process, l.processId, l.stream, l.line)
      addLogMinute.run(minute(l.at), l.stream)
    }
    db.exec('COMMIT')
    queue = []
  }

  const prune = () => {
    const cutoff = Date.now() - retentionDays * DAY
    for (const table of ['samples', 'events', 'logs', 'profiles', 'process_minutes', 'host_minutes', 'log_minutes', 'check_samples']) db.prepare(`DELETE FROM ${table} WHERE at < ?`).run(cutoff)
    db.prepare('DELETE FROM logs WHERE id <= (SELECT MAX(id) FROM logs) - ?').run(maxLogs)
  }
  prune()
  const timers = [setInterval(flush, 500), setInterval(prune, 60 * 60 * 1000)]

  return {
    db,
    addSample(server: string, pid: number, name: string, s: Sample, online: boolean) {
      insertSample.run(server, pid, name, s.at, s.cpu, s.memory, s.restarts, JSON.stringify(s.metrics))
      addProcessMinute.run(minute(s.at), server, pid, name, s.cpu, s.memory, Number(online))
    },
    /** Memory and disk are percentages. */
    addHostSample(server: string, cpu: number, memory: number, disk: number) {
      addHostMinute.run(minute(Date.now()), server, cpu, memory, disk)
    },
    /** Everything over a range, each series the same 60 steps long. null means nothing was reported then. */
    trends(span: Span) {
      flush()
      const { bucket, first, start, end, at } = axis(span)
      // Without the cast SQLite divides as decimals and nothing is grouped.
      const step = 'at / CAST(? AS INTEGER) AS step'
      const rows = (sql: string) => db.prepare(sql).all(bucket, start, end) as any[]
      const series = <T>(empty: T) => Array.from({ length: TREND_POINTS }, () => empty)
      const round = (v: number) => Math.round(v * 10) / 10

      type Trend = { server: string; id: number; name: string; cpu: (number | null)[]; memory: (number | null)[]; online: (number | null)[]; uptime: number }
      const processes = new Map<string, Trend & { up: number; seen: number }>()
      for (const r of rows(`SELECT server, pid, name, ${step}, SUM(cpu) AS cpu, SUM(memory) AS memory, SUM(online) AS online, SUM(n) AS n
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
      for (const r of rows(`SELECT server, ${step}, SUM(cpu) / SUM(n) AS cpu, SUM(memory) / SUM(n) AS memory, SUM(disk) / SUM(n) AS disk
        FROM host_minutes WHERE at BETWEEN ? AND ? GROUP BY server, step`)) {
        const h = hosts.get(r.server) ?? { server: r.server, cpu: series(null), memory: series(null), disk: series(null) }
        hosts.set(r.server, h)
        for (const field of ['cpu', 'memory', 'disk'] as const) h[field][r.step - first] = round(r[field])
      }
      const counts = (sql: string, name: string) => {
        const result = series(0)
        for (const r of rows(sql)) if (r.kind === name && result[r.step - first] !== undefined) result[r.step - first] = r.n
        return result
      }
      // PM2 reports 'online' each time an app starts, whether by hand, deploy or crash.
      const events = `SELECT ${step}, CASE type WHEN 'exception' THEN 'exception' ELSE 'start' END AS kind, COUNT(*) AS n FROM events
        WHERE at BETWEEN ? AND ? AND (type = 'exception' OR (type = 'event' AND message = 'online')) GROUP BY step, kind`
      const logs = `SELECT ${step}, stream AS kind, SUM(n) AS n FROM log_minutes WHERE at BETWEEN ? AND ? GROUP BY step, kind`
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
        db.prepare(`SELECT at / CAST(? AS INTEGER) AS step, SUM(cpu) / SUM(n) AS cpu, SUM(memory) / SUM(n) AS memory FROM process_minutes
          WHERE at BETWEEN ? AND ? AND server = ? AND pid = ? AND name = ? GROUP BY step`).all(bucket, start, end, server, pid, name)
      const samples = (server: string, pid: number, name: string) =>
        db.prepare(`SELECT at / CAST(? AS INTEGER) AS step, MAX(at), restarts, metrics FROM samples
          WHERE at BETWEEN ? AND ? AND server = ? AND pid = ? AND name = ? GROUP BY step`).all(bucket, start, end, server, pid, name)
          .map((r: any) => ({ ...r, metrics: JSON.parse(r.metrics) as Metrics }))
      return {
        at,
        read(server: string, pid: number, name: string, metric: string) {
          if (metric === 'cpu' || metric === 'memory') return place(usage(server, pid, name), r => r[metric])
          return place(samples(server, pid, name), r => (metric === 'restarts' ? r.restarts : r.metrics[metric.slice('custom:'.length)]))
        },
        /** Everything one process reported, by the same metric names. */
        readAll(server: string, pid: number, name: string) {
          const used = usage(server, pid, name)
          const seen = samples(server, pid, name)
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
    history(server: string, pid: number, name: string, { from, to }: Span): Sample[] {
      const bucket = Math.max(1, Math.floor((to - from) / 360))
      // SQLite takes the bare column from the row holding MAX(at).
      return db.prepare(`SELECT MAX(at) AS at, ROUND(AVG(cpu), 1) AS cpu, ROUND(AVG(memory)) AS memory, MAX(restarts) AS restarts, metrics
        FROM samples WHERE server = ? AND pid = ? AND name = ? AND at BETWEEN ? AND ? GROUP BY at / CAST(? AS INTEGER) ORDER BY at`)
        .all(server, pid, name, from, to, bucket)
        .map((r: any) => ({ ...r, metrics: JSON.parse(r.metrics) }))
    },
    /** Exceptions in the last hour, day and week, by app name. */
    exceptionCounts() {
      const ago = (hours: number) => Date.now() - hours * 60 * MINUTE
      const rows = db.prepare(`SELECT process, SUM(at >= ?) AS hour, SUM(at >= ?) AS day, COUNT(*) AS week FROM events
        WHERE type = 'exception' AND at >= ? GROUP BY process`).all(ago(1), ago(24), ago(24 * 7)) as any[]
      return new Map(rows.map(({ process, ...counts }) => [process as string, counts as { hour: number; day: number; week: number }]))
    },
    /** Deletes everything recorded about one server. */
    removeServer(server: string) {
      flush()
      for (const table of ['samples', 'events', 'logs', 'profiles', 'process_minutes', 'host_minutes']) db.prepare(`DELETE FROM ${table} WHERE server = ?`).run(server)
    },

    addEvent(e: Event) {
      const frame = e.stack?.split('\n').find(line => line.trim().startsWith('at '))?.trim() ?? ''
      const fingerprint = e.type === 'exception'
        ? createHash('sha1').update([e.process, e.message.replace(/\d+/g, 'N'), frame].join('|')).digest('hex').slice(0, 16)
        : null
      insertEvent.run(e.at, e.server, e.process, e.processId, e.type, e.message, e.stack ?? null, fingerprint)
    },
    events(limit = 200, filter?: { server: string; pid: number }): Event[] {
      const where = filter ? 'WHERE server = ? AND pid = ?' : ''
      const args = filter ? [filter.server, filter.pid] : []
      return db.prepare(`SELECT ${eventColumns} FROM events ${where} ORDER BY rowid DESC LIMIT ?`).all(...args, limit).map(event)
    },
    /** Exceptions grouped by process, message shape and top stack frame. */
    issues() {
      return db.prepare(`SELECT fingerprint, COUNT(*) AS count, MIN(at) AS first, MAX(at) AS last, server, process, pid AS processId, message, stack
        FROM events WHERE type = 'exception' GROUP BY fingerprint ORDER BY last DESC LIMIT 200`).all()
    },

    addLog(line: Omit<LogLine, 'id'>) {
      queue.push(line)
      if (queue.length >= 1000) flush()
    },
    logs({ server, pid, search, after, until, limit = 200 }: { server?: string; pid?: number; search?: string; after?: number; until?: number; limit?: number }): LogLine[] {
      flush()
      const where: string[] = []
      const args: (string | number)[] = []
      if (server) { where.push('server = ?'); args.push(server) }
      if (pid !== undefined) { where.push('pid = ?'); args.push(pid) }
      if (after) { where.push('id > ?'); args.push(after) }
      if (until) { where.push('at <= ?'); args.push(until) }
      if (search) { where.push("line LIKE ? ESCAPE '!'"); args.push(`%${search.replace(/[!%_]/g, '!$&')}%`) }
      const rows = db.prepare(`SELECT id, at, server, process, pid AS processId, stream, line FROM logs
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).all(...args, Math.min(limit, 1000))
      return rows.reverse() as unknown as LogLine[]
    },

    addProfile(server: string, process: string, type: string, data: string) {
      insertProfile.run(Date.now(), server, process, type, data)
    },
    removeProfile: (id: number) => void db.prepare('DELETE FROM profiles WHERE id = ?').run(id),
    // OCTET_LENGTH reads only the row's header; LENGTH would load every profile.
    profiles: () => db.prepare('SELECT id, at, server, process, type, OCTET_LENGTH(data) AS size FROM profiles ORDER BY id DESC LIMIT 100').all(),
    profile: (id: number) => db.prepare('SELECT type, process, data FROM profiles WHERE id = ?').get(id) as { type: string; process: string; data: string } | undefined,

    close() {
      timers.forEach(clearInterval)
      flush()
      db.close()
    },
  }
}
export type Store = ReturnType<typeof openStore>
