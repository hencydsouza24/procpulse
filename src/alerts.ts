// Alert rules, uptime checks and notifications.
import { connect } from 'node:net'
import type { ApiHandler } from './api.ts'
import type { Monitor } from './monitor.ts'
import type { Store } from './store.ts'

type Rule = { id: number; name: string; type: string; threshold: number; cooldown: number; webhook: string; metric: string | null }
type Check = { id: number; name: string; kind: 'http' | 'tcp'; target: string; interval: number; timeout: number; webhook: string }
type Subject = { server: string; process: string; processId: number }

const TICK_MS = 250
const LOOP_WINDOW_MS = 10 * 60 * 1000
const TYPES = ['process-down', 'server-offline', 'restart-loop', 'cpu', 'memory', 'exception', 'metric']

const isWebUrl = (value: unknown) => /^https?:\/\/./.test(String(value)) && URL.canParse(String(value))

async function probe({ kind, target, timeout }: Check) {
  if (kind === 'http') {
    const response = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(timeout * 1000) })
    await response.body?.cancel()
    return response.status < 400
  }
  const { hostname, port } = new URL('tcp://' + target)
  return new Promise<boolean>(resolve => {
    const socket = connect({ host: hostname, port: Number(port) })
    const done = (ok: boolean) => { socket.destroy(); resolve(ok) }
    socket.setTimeout(timeout * 1000, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

export function createAlerts({ db, addEvent }: Store, monitor: Monitor) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS alert_rules (id INTEGER PRIMARY KEY, name TEXT, type TEXT, threshold REAL, cooldown REAL, webhook TEXT);
    CREATE TABLE IF NOT EXISTS uptime_checks (id INTEGER PRIMARY KEY, name TEXT, kind TEXT, target TEXT, interval REAL, timeout REAL, webhook TEXT);
  `)
  if (!db.prepare("SELECT 1 FROM pragma_table_info('alert_rules') WHERE name = 'metric'").get()) db.exec('ALTER TABLE alert_rules ADD COLUMN metric TEXT')
  // Only exceptions that arrive from now on alert.
  let lastEvent = (db.prepare('SELECT MAX(rowid) AS id FROM events').get() as { id: number | null }).id ?? 0
  const newExceptions = db.prepare("SELECT rowid, server, process, pid AS processId, message FROM events WHERE type = 'exception' AND rowid > ? ORDER BY rowid")
  // shortcut: alert state lives in memory, so a restart can repeat an alert that is still true.
  const state = new Map<string, { alerted: boolean; sentAt: number }>()
  const restarts = new Map<string, { at: number; count: number }[]>()
  const checked = new Map<number, number>()
  const probing = new Set<number>()
  let closed = false

  const notify = (webhook: string, text: string, subject: Subject) => {
    addEvent({ at: Date.now(), ...subject, type: 'alert', message: text })
    fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(5000) })
      .then(response => response.body?.cancel())
      // The error is not logged: it can contain the webhook address, which is a secret.
      .catch(() => console.warn('alert delivery failed'))
  }

  /** Sends when something starts failing, at most once per cooldown, and once when it recovers. */
  const report = (key: string, failing: boolean, rule: { webhook: string; cooldown?: number }, text: string, subject: Subject) => {
    const s = state.get(key) ?? { alerted: false, sentAt: 0 }
    state.set(key, s)
    if (failing && !s.alerted && Date.now() - s.sentAt >= (rule.cooldown ?? 0) * 1000) {
      Object.assign(s, { alerted: true, sentAt: Date.now() })
      notify(rule.webhook, text, subject)
    } else if (!failing && s.alerted) {
      s.alerted = false
      notify(rule.webhook, 'Recovered: ' + text, subject)
    }
  }

  const recentRestarts = (key: string, count: number) => {
    const seen = (restarts.get(key) ?? []).filter(r => Date.now() - r.at < LOOP_WINDOW_MS)
    if (seen.at(-1)?.count !== count) seen.push({ at: Date.now(), count })
    restarts.set(key, seen)
    return count - seen[0].count
  }

  /** An exception is a moment, not a state: no recovery, one message per process per cooldown. */
  const reportException = (rule: Rule, e: Subject & { message: string }) => {
    const key = `rule ${rule.id} ${e.server} ${e.process}`
    if (Date.now() - (state.get(key)?.sentAt ?? 0) < rule.cooldown * 1000) return
    state.set(key, { alerted: false, sentAt: Date.now() })
    notify(rule.webhook, `${rule.name}: ${e.process} on ${e.server} threw: ${e.message}`, { server: e.server, process: e.process, processId: e.processId })
  }

  const evaluate = () => {
    const exceptions = newExceptions.all(lastEvent) as (Subject & { rowid: number; message: string })[]
    lastEvent = exceptions.at(-1)?.rowid ?? lastEvent
    const rules = db.prepare('SELECT * FROM alert_rules').all() as Rule[]
    for (const rule of rules) if (rule.type === 'exception') for (const e of exceptions) reportException(rule, e)
    if (!rules.length) return
    for (const s of monitor.servers()) {
      for (const rule of rules) {
        if (rule.type === 'exception') continue
        const server = { server: s.name, process: '', processId: -1 }
        if (rule.type === 'server-offline') {
          report(`rule ${rule.id} ${s.name}`, !s.online, rule, `${rule.name}: ${s.name} is offline`, server)
          continue
        }
        if (!s.online) continue
        for (const p of s.processes) {
          const key = `rule ${rule.id} ${s.name} ${p.id} ${p.name}`
          const [failing, what] =
            rule.type === 'process-down' ? [p.status !== 'online', `is ${p.status}`]
            : rule.type === 'restart-loop' ? [recentRestarts(key, p.restarts) >= rule.threshold, `restarted ${rule.threshold} or more times in 10 minutes`]
            : rule.type === 'cpu' ? [p.cpu >= rule.threshold, `CPU at or above ${rule.threshold}%`]
            : rule.type === 'metric' ? [(p.metrics[rule.metric!] ?? -Infinity) >= rule.threshold, `${rule.metric} at or above ${rule.threshold}`]
            : [p.memory >= rule.threshold * 1024 * 1024, `memory at or above ${rule.threshold} MB`]
          report(key, failing, rule, `${rule.name}: ${p.name} on ${s.name} ${what}`, { server: s.name, process: p.name, processId: p.id })
        }
      }
    }
  }

  const runChecks = () => {
    for (const check of db.prepare('SELECT * FROM uptime_checks').all() as Check[]) {
      if (probing.has(check.id) || Date.now() - (checked.get(check.id) ?? 0) < check.interval * 1000) continue
      probing.add(check.id)
      checked.set(check.id, Date.now())
      probe(check).catch(() => false).then(ok => {
        probing.delete(check.id)
        if (!closed) report(`check ${check.id}`, !ok, check, `${check.name} is not answering`, { server: 'uptime', process: check.name, processId: -1 })
      })
    }
  }

  const timer = setInterval(() => { evaluate(); runChecks() }, TICK_MS)

  const tables = {
    alerts: { table: 'alert_rules', columns: ['name', 'type', 'threshold', 'cooldown', 'webhook', 'metric'] },
    checks: { table: 'uptime_checks', columns: ['name', 'kind', 'target', 'interval', 'timeout', 'webhook'] },
  }

  const invalid = (kind: string, v: any) => {
    const atLeast = (value: unknown, min: number) => typeof value === 'number' && Number.isFinite(value) && value >= min
    if (!v.name || !isWebUrl(v.webhook)) return 'a name and an http(s) webhook address are required'
    if (kind === 'alerts') {
      if (!TYPES.includes(v.type)) return 'unknown alert type'
      if (!atLeast(v.threshold, 0) || !atLeast(v.cooldown, 0)) return 'threshold and cooldown must be numbers, 0 or more'
      if (v.type === 'metric' && !v.metric) return 'give the metric name'
      return
    }
    const target = v.kind === 'http' ? isWebUrl(v.target) : v.kind === 'tcp' && /^[^\s/]+:\d{1,5}$/.test(v.target) && URL.canParse('tcp://' + v.target)
    if (!target) return 'give an http(s) address, or host:port for TCP'
    if (!atLeast(v.interval, 0.2) || !atLeast(v.timeout, 0.1)) return 'interval and timeout are in seconds'
  }

  const api: ApiHandler = ({ method, path, body }) => {
    const kind = /^\/api\/(alerts|checks)$/.exec(path)?.[1] as keyof typeof tables | undefined
    if (!kind) return
    const { table, columns } = tables[kind]
    // Webhook addresses are secrets, so they are never sent back.
    if (method === 'GET') return [200, db.prepare(`SELECT id, ${columns.filter(c => c !== 'webhook')} FROM ${table} ORDER BY id`).all()]
    if (method === 'POST') {
      const v = { threshold: 0, cooldown: 300, interval: 60, timeout: 10, ...body }
      v.metric = v.type === 'metric' ? String(v.metric ?? '').trim().slice(0, 100) : null
      v.name = String(v.name ?? '').trim().slice(0, 60)
      const problem = invalid(kind, v)
      if (problem) return [400, { msg: problem }]
      // Handles what already arrived, so a new rule does not alert on it.
      evaluate()
      const added = db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`).run(...columns.map(c => v[c]))
      return [200, { id: Number(added.lastInsertRowid) }]
    }
    if (method === 'DELETE') {
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(Number(body?.id))
      const prefix = `${kind === 'alerts' ? 'rule' : 'check'} ${Number(body?.id)}`
      for (const key of state.keys()) if (key === prefix || key.startsWith(prefix + ' ')) state.delete(key)
      return [200, {}]
    }
  }

  return {
    api,
    close() {
      closed = true
      clearInterval(timer)
    },
  }
}
