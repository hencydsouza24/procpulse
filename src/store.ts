// SQLite storage for samples, events, logs and profiles.
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

export type Metrics = Record<string, number>
export type Sample = { at: number; cpu: number; memory: number; restarts: number; metrics: Metrics }
export type EventType = 'event' | 'exception' | 'action' | 'alert'
export type Event = { at: number; server: string; process: string; processId: number; type: EventType; message: string; stack?: string }
export type LogLine = { id: number; at: number; server: string; process: string; processId: number; stream: string; line: string }

const DAY = 24 * 60 * 60 * 1000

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
    CREATE TABLE IF NOT EXISTS profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, server TEXT, process TEXT, type TEXT, data TEXT);
  `)

  const insertSample = db.prepare('INSERT INTO samples VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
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
    for (const l of queue) insertLog.run(l.at, l.server, l.process, l.processId, l.stream, l.line)
    db.exec('COMMIT')
    queue = []
  }

  const prune = () => {
    const cutoff = Date.now() - retentionDays * DAY
    for (const table of ['samples', 'events', 'logs', 'profiles']) db.prepare(`DELETE FROM ${table} WHERE at < ?`).run(cutoff)
    db.prepare('DELETE FROM logs WHERE id <= (SELECT MAX(id) FROM logs) - ?').run(maxLogs)
  }
  prune()
  const timers = [setInterval(flush, 500), setInterval(prune, 60 * 60 * 1000)]

  return {
    db,
    addSample(server: string, pid: number, name: string, s: Sample) {
      insertSample.run(server, pid, name, s.at, s.cpu, s.memory, s.restarts, JSON.stringify(s.metrics))
    },
    /** At most about 360 points, however long the range. */
    history(server: string, pid: number, name: string, rangeMs: number): Sample[] {
      const bucket = Math.max(1, Math.floor(rangeMs / 360))
      // SQLite takes the bare column from the row holding MAX(at).
      return db.prepare(`SELECT MAX(at) AS at, ROUND(AVG(cpu), 1) AS cpu, ROUND(AVG(memory)) AS memory, MAX(restarts) AS restarts, metrics
        FROM samples WHERE server = ? AND pid = ? AND name = ? AND at >= ? GROUP BY at / ? ORDER BY at`)
        .all(server, pid, name, Date.now() - rangeMs, bucket)
        .map((r: any) => ({ ...r, metrics: JSON.parse(r.metrics) }))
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
    profiles: () => db.prepare('SELECT id, at, server, process, type, LENGTH(data) AS size FROM profiles ORDER BY id DESC LIMIT 100').all(),
    profile: (id: number) => db.prepare('SELECT type, process, data FROM profiles WHERE id = ?').get(id) as { type: string; process: string; data: string } | undefined,

    close() {
      timers.forEach(clearInterval)
      flush()
      db.close()
    },
  }
}
export type Store = ReturnType<typeof openStore>
