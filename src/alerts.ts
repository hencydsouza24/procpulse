// Alert rules, uptime checks and notifications.
import { connect } from 'node:net'
import { createTransport } from 'nodemailer'
import type { ApiHandler } from './api.ts'
import type { Monitor } from './monitor.ts'
import type { Store } from './store.ts'

export type SmtpOptions = { url: string; from: string }
/** Where a message goes. Headers are a JSON object, for webhooks that need a token. */
type Channel = { webhook: string; email: string; headers: string }
/** servers and processes are JSON lists of names; an empty list means all. */
type Rule = Channel & { id: number; name: string; type: string; operator: string; threshold: number; cooldown: number; metric: string | null; servers: string; processes: string; action: string }
type Check = Channel & { id: number; name: string; kind: 'http' | 'tcp'; target: string; interval: number; timeout: number }
type Subject = { server: string; process: string; processId: number }

const TICK_MS = 250
const LOOP_WINDOW_MS = 10 * 60 * 1000
const TYPES = ['process-down', 'server-offline', 'restart-loop', 'cpu', 'memory', 'exception', 'metric']
const ACTIONS = ['restart', 'reload', 'cpu-profile', 'heap-profile']
// An action can end the condition that fired it, so without a pause it could repeat forever.
const MIN_ACTION_COOLDOWN = 60
const COMPARE: Record<string, { says: string; test: (value: number, threshold: number) => boolean }> = {
  above: { says: 'at or above', test: (v, t) => v >= t },
  below: { says: 'at or below', test: (v, t) => v <= t },
  equal: { says: 'equal to', test: (v, t) => v === t },
}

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

export function createAlerts({ db, addEvent }: Store, monitor: Monitor, smtp?: SmtpOptions) {
  const mailer = smtp && createTransport(smtp.url)
  db.exec(`
    CREATE TABLE IF NOT EXISTS alert_rules (id INTEGER PRIMARY KEY, name TEXT, type TEXT, threshold REAL, cooldown REAL, webhook TEXT);
    CREATE TABLE IF NOT EXISTS uptime_checks (id INTEGER PRIMARY KEY, name TEXT, kind TEXT, target TEXT, interval REAL, timeout REAL, webhook TEXT);
  `)
  const addColumn = (table: string, name: string, type: string) => {
    if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
  }
  addColumn('alert_rules', 'metric', 'TEXT')
  addColumn('alert_rules', 'operator', "TEXT DEFAULT 'above'")
  addColumn('alert_rules', 'servers', "TEXT DEFAULT '[]'")
  addColumn('alert_rules', 'processes', "TEXT DEFAULT '[]'")
  addColumn('alert_rules', 'action', "TEXT DEFAULT ''")
  for (const table of ['alert_rules', 'uptime_checks']) {
    addColumn(table, 'email', "TEXT DEFAULT ''")
    addColumn(table, 'headers', "TEXT DEFAULT '{}'")
  }
  // Only exceptions that arrive from now on alert.
  let lastEvent = (db.prepare('SELECT MAX(rowid) AS id FROM events').get() as { id: number | null }).id ?? 0
  const newExceptions = db.prepare("SELECT rowid, server, process, pid AS processId, message FROM events WHERE type = 'exception' AND rowid > ? ORDER BY rowid")
  // shortcut: alert state lives in memory, so a restart can repeat an alert that is still true.
  const state = new Map<string, { alerted: boolean; sentAt: number }>()
  const restarts = new Map<string, { at: number; count: number }[]>()
  const checked = new Map<number, number>()
  const probing = new Set<number>()
  let closed = false

  const notify = (to: Channel, text: string, subject: Subject) => {
    addEvent({ at: Date.now(), ...subject, type: 'alert', message: text })
    // The error is not logged: it can contain the webhook address or mail login, which are secrets.
    const failed = (how: string) => () => console.warn(`alert delivery by ${how} failed`)
    if (to.webhook) {
      fetch(to.webhook, { method: 'POST', headers: { ...JSON.parse(to.headers), 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(5000) })
        .then(response => response.body?.cancel())
        .catch(failed('webhook'))
    }
    if (to.email && mailer) mailer.sendMail({ from: smtp!.from, to: to.email, subject: text.slice(0, 150), text }).catch(failed('email'))
  }

  const act = async (rule: Rule, { server, process, processId }: Subject) => {
    if (!rule.action) return
    const result = rule.action === 'restart' || rule.action === 'reload'
      ? await monitor.control(server, processId, rule.action)
      : monitor.profile(server, processId, rule.action === 'heap-profile' ? 'heap' : 'cpu', 10)
    if (closed) return
    addEvent({ at: Date.now(), server, process, processId, type: 'action', message: `${rule.action} by alert "${rule.name}": ${result.ok ? 'done' : 'failed, ' + (result.message ?? 'PM2 refused')}` })
  }

  /** Sends when something starts failing, at most once per cooldown, and once when it recovers. True when it just fired. */
  const report = (key: string, failing: boolean, rule: Channel & { cooldown?: number }, text: string, subject: Subject) => {
    const s = state.get(key) ?? { alerted: false, sentAt: 0 }
    state.set(key, s)
    if (failing && !s.alerted && Date.now() - s.sentAt >= (rule.cooldown ?? 0) * 1000) {
      Object.assign(s, { alerted: true, sentAt: Date.now() })
      notify(rule, text, subject)
      return true
    } else if (!failing && s.alerted) {
      s.alerted = false
      notify(rule, 'Recovered: ' + text, subject)
    }
    return false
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
    const subject = { server: e.server, process: e.process, processId: e.processId }
    notify(rule, `${rule.name}: ${e.process} on ${e.server} threw: ${e.message}`, subject)
    void act(rule, subject)
  }

  const covers = (list: string, name: string) => {
    const names = JSON.parse(list) as string[]
    return !names.length || names.includes(name)
  }

  const evaluate = () => {
    const exceptions = newExceptions.all(lastEvent) as (Subject & { rowid: number; message: string })[]
    lastEvent = exceptions.at(-1)?.rowid ?? lastEvent
    const rules = db.prepare('SELECT * FROM alert_rules').all() as Rule[]
    for (const rule of rules) if (rule.type === 'exception') for (const e of exceptions) if (covers(rule.servers, e.server) && covers(rule.processes, e.process)) reportException(rule, e)
    if (!rules.length) return
    for (const s of monitor.servers()) {
      for (const rule of rules) {
        if (rule.type === 'exception' || !covers(rule.servers, s.name)) continue
        const server = { server: s.name, process: '', processId: -1 }
        if (rule.type === 'server-offline') {
          report(`rule ${rule.id} ${s.name}`, !s.online, rule, `${rule.name}: ${s.name} is offline`, server)
          continue
        }
        if (!s.online) continue
        const { says, test } = COMPARE[rule.operator]
        for (const p of s.processes) {
          if (!covers(rule.processes, p.name)) continue
          const value = rule.type === 'cpu' ? p.cpu : rule.type === 'memory' ? p.memory / 1024 / 1024 : p.metrics[rule.metric ?? '']
          const key = `rule ${rule.id} ${s.name} ${p.id} ${p.name}`
          const [failing, what] =
            rule.type === 'process-down' ? [p.status !== 'online', `is ${p.status}`]
            : rule.type === 'restart-loop' ? [recentRestarts(key, p.restarts) >= rule.threshold, `restarted ${rule.threshold} or more times in 10 minutes`]
            : [value !== undefined && p.status === 'online' && test(value, rule.threshold),
              rule.type === 'cpu' ? `CPU ${says} ${rule.threshold}%` : rule.type === 'memory' ? `memory ${says} ${rule.threshold} MB` : `${rule.metric} ${says} ${rule.threshold}`]
          const subject = { server: s.name, process: p.name, processId: p.id }
          if (report(key, failing, rule, `${rule.name}: ${p.name} on ${s.name} ${what}`, subject)) void act(rule, subject)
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
    alerts: { table: 'alert_rules', columns: ['name', 'type', 'threshold', 'cooldown', 'webhook', 'metric', 'operator', 'servers', 'processes', 'action', 'email', 'headers'] },
    checks: { table: 'uptime_checks', columns: ['name', 'kind', 'target', 'interval', 'timeout', 'webhook', 'email', 'headers'] },
  }

  const invalid = (kind: string, v: any) => {
    const atLeast = (value: unknown, min: number) => typeof value === 'number' && Number.isFinite(value) && value >= min
    if (!v.name) return 'give it a name'
    if (v.webhook && !isWebUrl(v.webhook)) return 'the webhook must be an http(s) address'
    if (v.email && !/^[^\s@,<>]+@[^\s@,<>]+$/.test(v.email)) return 'give one email address'
    if (v.email && !mailer) return 'email is not set up on this Procpulse server, see PROCPULSE_SMTP_URL'
    if (!v.webhook && !v.email && !v.action) return 'choose a webhook, an email address or an action'
    try { new Headers(JSON.parse(v.headers)) } catch { return 'webhook headers need valid names and values' }
    if (kind === 'alerts') {
      if (!TYPES.includes(v.type)) return 'unknown alert type'
      if (!Object.hasOwn(COMPARE, v.operator)) return 'compare with above, below or equal'
      if (v.action && !ACTIONS.includes(v.action)) return 'unknown action'
      if (v.action && v.type === 'server-offline') return 'an offline server cannot run an action'
      if (v.action && !atLeast(v.cooldown, MIN_ACTION_COOLDOWN)) return `with an action, the cooldown must be ${MIN_ACTION_COOLDOWN} seconds or more`
      if (!atLeast(v.threshold, 0) || !atLeast(v.cooldown, 0)) return 'threshold and cooldown must be numbers, 0 or more'
      if (v.type === 'metric' && !v.metric) return 'give the metric name'
      return
    }
    const target = v.kind === 'http' ? isWebUrl(v.target) : v.kind === 'tcp' && /^[^\s/]+:\d{1,5}$/.test(v.target) && URL.canParse('tcp://' + v.target)
    if (!target) return 'give an http(s) address, or host:port for TCP'
    if (!atLeast(v.interval, 0.2) || !atLeast(v.timeout, 0.1)) return 'interval and timeout are in seconds'
  }

  const names = (value: unknown) => JSON.stringify(Array.isArray(value) ? value.slice(0, 100).map(String) : [])

  const api: ApiHandler = ({ method, path, body }) => {
    if (method === 'GET' && path === '/api/channels') return [200, { email: Boolean(mailer) }]
    const kind = /^\/api\/(alerts|checks)$/.exec(path)?.[1] as keyof typeof tables | undefined
    if (!kind) return
    const { table, columns } = tables[kind]
    // Webhook addresses and headers are secrets, so they are never sent back.
    if (method === 'GET') {
      const rows = db.prepare(`SELECT id, webhook != '' AS hasWebhook, ${columns.filter(c => c !== 'webhook' && c !== 'headers')} FROM ${table} ORDER BY id`).all() as any[]
      return [200, rows.map(r => ({ ...r, hasWebhook: Boolean(r.hasWebhook), ...(kind === 'alerts' && { servers: JSON.parse(r.servers), processes: JSON.parse(r.processes) }) }))]
    }
    if (method === 'POST') {
      const v = { threshold: 0, cooldown: 300, interval: 60, timeout: 10, operator: 'above', ...body }
      for (const field of ['webhook', 'email', 'action']) v[field] = String(v[field] ?? '').trim()
      v.servers = names(v.servers)
      v.processes = names(v.processes)
      v.headers = JSON.stringify(v.headers ?? {})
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
