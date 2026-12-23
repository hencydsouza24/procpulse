// Alert rules, uptime checks and notifications.
import { connect } from 'node:net'
import { connect as connectTls } from 'node:tls'
import { createTransport } from 'nodemailer'
import { RANGES, type ApiHandler } from './api.ts'
import type { Monitor } from './monitor.ts'
import type { Store } from './store.ts'

export type SmtpOptions = { url: string; from: string }
/** Where a message goes. Headers are a JSON object, for webhooks that need a token. */
type Channel = { webhook: string; email: string; headers: string; pagerduty: string }
/** servers and processes are JSON lists of names; an empty list means all. */
type Rule = Channel & { id: number; name: string; type: string; operator: string; threshold: number; cooldown: number; metric: string | null; servers: string; processes: string; action: string; hold: number }
type Check = Channel & { id: number; name: string; kind: 'http' | 'tcp'; target: string; interval: number; timeout: number
  /** 0 or empty turns each of these off; status 0 accepts anything below 400. */
  status: number; body: string; retries: number; maxLatency: number; sslDays: number; paused: number
}
type Probe = { ok: boolean; detail: string }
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

const DAY_MS = 24 * 60 * 60 * 1000
const SSL_EVERY_MS = 60 * 60 * 1000
const MAX_BODY = 1024 * 1024

async function contains(response: Response, wanted: string) {
  const decoder = new TextDecoder()
  let text = ''
  for await (const chunk of response.body ?? []) {
    text += decoder.decode(chunk, { stream: true })
    if (text.includes(wanted)) return true
    if (text.length > MAX_BODY) return false
  }
  return false
}

/** When the certificate of an https address ends. Works for certificates that are not trusted too. */
function certificateExpiry(target: string) {
  const { hostname, port } = new URL(target)
  return new Promise<number | undefined>(resolve => {
    const socket = connectTls({ host: hostname, port: Number(port) || 443, servername: /^[\d.]+$|:/.test(hostname) ? undefined : hostname, rejectUnauthorized: false })
    const done = (at?: number) => { socket.destroy(); resolve(at) }
    socket.setTimeout(10_000, () => done())
    socket.once('secureConnect', () => done(Date.parse(socket.getPeerCertificate().valid_to) || undefined))
    socket.once('error', () => done())
  })
}

async function probe({ kind, target, timeout, status, body }: Check): Promise<Probe> {
  if (kind === 'http') {
    const response = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(timeout * 1000) })
    if (status ? response.status !== status : response.status >= 400) {
      await response.body?.cancel()
      return { ok: false, detail: `HTTP ${response.status}${status ? `, expected ${status}` : ''}` }
    }
    if (body && !(await contains(response, body))) return { ok: false, detail: 'expected text not found' }
    await response.body?.cancel().catch(() => {})
    return { ok: true, detail: `HTTP ${response.status}` }
  }
  const { hostname, port } = new URL('tcp://' + target)
  return new Promise(resolve => {
    const socket = connect({ host: hostname, port: Number(port) })
    const done = (ok: boolean) => { socket.destroy(); resolve({ ok, detail: ok ? 'connected' : 'no connection' }) }
    socket.setTimeout(timeout * 1000, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

export const PAGERDUTY_URL = 'https://events.pagerduty.com/v2/enqueue'

export function createAlerts({ db, addEvent }: Store, monitor: Monitor, smtp?: SmtpOptions, pagerDutyUrl = PAGERDUTY_URL) {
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
    addColumn(table, 'pagerduty', "TEXT DEFAULT ''")
    addColumn(table, 'paused', 'REAL DEFAULT 0')
  }
  addColumn('alert_rules', 'hold', 'REAL DEFAULT 0')
  for (const name of ['status', 'retries', 'maxLatency', 'sslDays']) addColumn('uptime_checks', name, 'REAL DEFAULT 0')
  addColumn('uptime_checks', 'body', "TEXT DEFAULT ''")
  const addCheckSample = db.prepare('INSERT INTO check_samples VALUES (?, ?, ?, ?)')
  // Only exceptions that arrive from now on alert.
  let lastEvent = (db.prepare('SELECT MAX(rowid) AS id FROM events').get() as { id: number | null }).id ?? 0
  const newExceptions = db.prepare("SELECT rowid, server, process, pid AS processId, message FROM events WHERE type = 'exception' AND rowid > ? ORDER BY rowid")
  // shortcut: alert state lives in memory, so a restart can repeat an alert that is still true.
  const state = new Map<string, { alerted: boolean; sentAt: number; since?: number }>()
  const restarts = new Map<string, { at: number; count: number }[]>()
  const checked = new Map<number, number>()
  const probing = new Set<number>()
  const last = new Map<number, Probe & { at: number; latency: number }>()
  const failures = new Map<number, number>()
  const certificates = new Map<number, { checkedAt: number; expires?: number }>()
  let closed = false

  const post = async (url: string, body: unknown, headers = {}) => {
    const response = await fetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) })
    await response.body?.cancel()
    if (!response.ok) return `HTTP ${response.status}`
  }
  /** Sends to every destination. Resolves to what went wrong, one line each. */
  const deliver = async (to: Channel, text: string, incident?: { key: string; source: string; isOver: boolean }) => {
    const attempts: [string, Promise<unknown>][] = []
    if (to.webhook) attempts.push(['webhook', post(to.webhook, { text }, JSON.parse(to.headers))])
    if (to.email && mailer) attempts.push(['email', mailer.sendMail({ from: smtp!.from, to: to.email, subject: text.slice(0, 150), text }).then(() => undefined)])
    if (to.pagerduty) {
      const { key = 'procpulse test', source = 'procpulse', isOver = false } = incident ?? {}
      attempts.push(['PagerDuty', post(pagerDutyUrl, {
        routing_key: to.pagerduty, event_action: isOver ? 'resolve' : 'trigger', dedup_key: key,
        payload: { summary: text.slice(0, 1000), source, severity: 'error' },
      })])
    }
    // Error details are left out: they can contain the webhook address or mail login, which are secrets.
    const results = await Promise.all(attempts.map(async ([how, sent]) => {
      const problem = await sent.catch(() => 'could not be sent')
      return problem ? [`${how}: ${problem}`] : []
    }))
    return results.flat()
  }
  const notify = (to: Channel, text: string, subject: Subject, key: string, isOver = false) => {
    addEvent({ at: Date.now(), ...subject, type: 'alert', message: text })
    void deliver(to, text, { key: `procpulse ${key}`, source: subject.server, isOver }).then(problems => problems.forEach(p => console.warn(`alert delivery failed, ${p}`)))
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
  const report = (key: string, failing: boolean, rule: Channel & { cooldown?: number; hold?: number }, text: string, subject: Subject) => {
    const s = state.get(key) ?? { alerted: false, sentAt: 0 }
    state.set(key, s)
    s.since = failing ? s.since ?? Date.now() : undefined
    if (failing && Date.now() - s.since! >= (rule.hold ?? 0) * 1000 && !s.alerted && Date.now() - s.sentAt >= (rule.cooldown ?? 0) * 1000) {
      Object.assign(s, { alerted: true, sentAt: Date.now() })
      notify(rule, text, subject, key)
      return true
    } else if (!failing && s.alerted) {
      s.alerted = false
      notify(rule, 'Recovered: ' + text, subject, key, true)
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
    notify(rule, `${rule.name}: ${e.process} on ${e.server} threw: ${e.message}`, subject, key)
    void act(rule, subject)
  }

  const covers = (list: string, name: string) => {
    const names = JSON.parse(list) as string[]
    return !names.length || names.includes(name)
  }

  const evaluate = () => {
    const exceptions = newExceptions.all(lastEvent) as (Subject & { rowid: number; message: string })[]
    lastEvent = exceptions.at(-1)?.rowid ?? lastEvent
    const rules = db.prepare('SELECT * FROM alert_rules WHERE NOT paused').all() as Rule[]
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

  const runCheck = async (check: Check) => {
    const started = performance.now()
    const { ok, detail } = await probe(check).catch(() => ({ ok: false, detail: 'no answer' }))
    const latency = Math.round(performance.now() - started)
    const secure = check.kind === 'http' && check.target.startsWith('https:')
    if (secure && Date.now() - (certificates.get(check.id)?.checkedAt ?? 0) > SSL_EVERY_MS) {
      certificates.set(check.id, { checkedAt: Date.now(), expires: await certificateExpiry(check.target) })
    }
    // The check may have been deleted or paused while it ran.
    if (closed || !db.prepare('SELECT 1 FROM uptime_checks WHERE id = ? AND NOT paused').get(check.id)) return
    const at = Date.now()
    last.set(check.id, { at, ok, detail, latency })
    addCheckSample.run(check.id, at, Number(ok), latency)
    const failed = ok ? 0 : (failures.get(check.id) ?? 0) + 1
    failures.set(check.id, failed)
    const subject = { server: 'uptime', process: check.name, processId: -1 }
    if (ok || failed > check.retries) report(`check ${check.id}`, !ok, check, `${check.name} is not answering`, subject)
    if (check.maxLatency && ok) report(`check ${check.id} latency`, latency > check.maxLatency, check, `${check.name} took longer than ${check.maxLatency} ms`, subject)
    const expires = certificates.get(check.id)?.expires
    if (check.sslDays && expires) {
      const days = Math.floor((expires - at) / DAY_MS)
      report(`check ${check.id} certificate`, days <= check.sslDays, check, `${check.name}: certificate ${days < 0 ? 'has expired' : `expires in ${days} days`}`, subject)
    }
  }

  const runChecks = () => {
    for (const check of db.prepare('SELECT * FROM uptime_checks WHERE NOT paused').all() as Check[]) {
      if (probing.has(check.id) || Date.now() - (checked.get(check.id) ?? 0) < check.interval * 1000) continue
      probing.add(check.id)
      checked.set(check.id, Date.now())
      runCheck(check).catch(error => console.error(`uptime check "${check.name}" failed to run:`, error)).finally(() => probing.delete(check.id))
    }
  }

  const timer = setInterval(() => { evaluate(); runChecks() }, TICK_MS)

  const tables = {
    alerts: { table: 'alert_rules', columns: ['name', 'type', 'threshold', 'cooldown', 'webhook', 'metric', 'operator', 'servers', 'processes', 'action', 'email', 'headers', 'pagerduty', 'hold', 'paused'] },
    checks: { table: 'uptime_checks', columns: ['name', 'kind', 'target', 'interval', 'timeout', 'webhook', 'email', 'headers', 'pagerduty', 'status', 'body', 'retries', 'maxLatency', 'sslDays', 'paused'] },
  }

  const invalid = (kind: string, v: any) => {
    const atLeast = (value: unknown, min: number) => typeof value === 'number' && Number.isFinite(value) && value >= min
    if (!v.name) return 'give it a name'
    if (v.webhook && !isWebUrl(v.webhook)) return 'the webhook must be an http(s) address'
    if (v.email && !/^[^\s@,<>]+@[^\s@,<>]+$/.test(v.email)) return 'give one email address'
    if (v.email && !mailer) return 'email is not set up on this Procpulse server, see PROCPULSE_SMTP_URL'
    if (!v.webhook && !v.email && !v.pagerduty && !v.action) return 'choose a webhook, an email address, PagerDuty or an action'
    try { new Headers(JSON.parse(v.headers)) } catch { return 'webhook headers need valid names and values' }
    if (kind === 'alerts') {
      if (!TYPES.includes(v.type)) return 'unknown alert type'
      if (!Object.hasOwn(COMPARE, v.operator)) return 'compare with above, below or equal'
      if (v.action && !ACTIONS.includes(v.action)) return 'unknown action'
      if (v.action && v.type === 'server-offline') return 'an offline server cannot run an action'
      if (v.action && !atLeast(v.cooldown, MIN_ACTION_COOLDOWN)) return `with an action, the cooldown must be ${MIN_ACTION_COOLDOWN} seconds or more`
      if (![v.threshold, v.cooldown, v.hold].every(n => atLeast(n, 0))) return 'threshold and waiting times must be numbers, 0 or more'
      if (v.type === 'metric' && !v.metric) return 'give the metric name'
      return
    }
    const target = v.kind === 'http' ? isWebUrl(v.target) : v.kind === 'tcp' && /^[^\s/]+:\d{1,5}$/.test(v.target) && URL.canParse('tcp://' + v.target)
    if (!target) return 'give an http(s) address, or host:port for TCP'
    if (![v.status, v.retries, v.maxLatency, v.sslDays].every(n => atLeast(n, 0))) return 'status, retries, latency and certificate days must be numbers, 0 or more'
    if (!atLeast(v.interval, 0.2) || !atLeast(v.timeout, 0.1)) return 'interval and timeout are in seconds'
  }

  /** After a change, what was already reported no longer counts. */
  const forget = (kind: keyof typeof tables, id: number) => {
    const prefix = `${kind === 'alerts' ? 'rule' : 'check'} ${id}`
    for (const key of state.keys()) if (key === prefix || key.startsWith(prefix + ' ')) state.delete(key)
    if (kind === 'checks') for (const map of [failures, checked, certificates]) map.delete(id)
  }

  const names = (value: unknown) => JSON.stringify(Array.isArray(value) ? value.slice(0, 100).map(String) : [])

  const api: ApiHandler = ({ method, path, url, body }) => {
    if (method === 'GET' && path === '/api/channels') return [200, { email: Boolean(mailer) }]
    if (method === 'GET' && path === '/api/check') {
      const id = Number(url.searchParams.get('id'))
      const range = RANGES[url.searchParams.get('range') ?? '24h'] ?? RANGES['24h']
      // MIN(ok): a point covering several checks is bad when any of them failed.
      const points = db.prepare(`SELECT MAX(at) AS at, ROUND(AVG(latency)) AS latency, MIN(ok) AS ok FROM check_samples
        WHERE check_id = ? AND at >= ? GROUP BY at / CAST(? AS INTEGER) ORDER BY 1`).all(id, Date.now() - range, Math.max(1, Math.floor(range / 360)))
      return [200, { points }]
    }
    const [, on, step] = /^\/api\/(alerts|checks)\/(pause|test)$/.exec(path) ?? []
    if (method === 'POST' && on) {
      const id = Number(body?.id)
      const { table } = tables[on as keyof typeof tables]
      if (step === 'test') {
        const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as (Channel & { name: string }) | undefined
        if (!row) return [404, { msg: 'it no longer exists' }]
        if (!row.webhook && !row.email && !row.pagerduty) return [400, { msg: 'it sends no messages' }]
        return deliver(row, `Test from Procpulse: "${row.name}" can reach you.`).then(problems => [200, problems.length ? { ok: false, message: problems.join('; ') } : { ok: true }])
      }
      db.prepare(`UPDATE ${table} SET paused = ? WHERE id = ?`).run(Number(Boolean(body?.paused)), id)
      forget(on as keyof typeof tables, id)
      return [200, {}]
    }
    const kind = /^\/api\/(alerts|checks)$/.exec(path)?.[1] as keyof typeof tables | undefined
    if (!kind) return
    const { table, columns } = tables[kind]
    // Webhook addresses and headers are secrets, so they are never sent back.
    if (method === 'GET') {
      const rows = db.prepare(`SELECT id, webhook != '' AS hasWebhook, pagerduty != '' AS hasPagerduty, ${columns.filter(c => !['webhook', 'headers', 'pagerduty'].includes(c))} FROM ${table} ORDER BY id`).all() as any[]
      return [200, rows.map(r => ({
        ...r, hasWebhook: Boolean(r.hasWebhook), hasPagerduty: Boolean(r.hasPagerduty), paused: Boolean(r.paused),
        ...(kind === 'alerts' ? { servers: JSON.parse(r.servers), processes: JSON.parse(r.processes) } : {
          last: last.get(r.id), sslExpires: certificates.get(r.id)?.expires,
          uptime: (db.prepare('SELECT AVG(ok) AS uptime FROM check_samples WHERE check_id = ? AND at >= ?').get(r.id, Date.now() - DAY_MS) as any).uptime,
        }),
      }))]
    }
    if (method === 'POST') {
      const old = body?.id === undefined ? undefined : db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(Number(body.id)) as any
      if (body?.id !== undefined && !old) return [404, { msg: 'it no longer exists' }]
      // What an edit leaves out stays as it was, so secrets need not be typed again.
      const kept = old && { ...old, headers: JSON.parse(old.headers), ...(kind === 'alerts' && { servers: JSON.parse(old.servers), processes: JSON.parse(old.processes) }) }
      const v = { hold: 0, threshold: 0, cooldown: 300, interval: 60, timeout: 10, operator: 'above', status: 0, retries: 0, maxLatency: 0, sslDays: 0, ...kept, ...body, paused: old?.paused ?? 0 }
      v.body = String(v.body ?? '').slice(0, 500)
      for (const field of ['webhook', 'email', 'pagerduty', 'action']) v[field] = String(v[field] ?? '').trim()
      v.servers = names(v.servers)
      v.processes = names(v.processes)
      v.headers = JSON.stringify(v.headers ?? {})
      v.metric = v.type === 'metric' ? String(v.metric ?? '').trim().slice(0, 100) : null
      v.name = String(v.name ?? '').trim().slice(0, 60)
      const problem = invalid(kind, v)
      if (problem) return [400, { msg: problem }]
      // Handles what already arrived, so a new rule does not alert on it.
      evaluate()
      if (old) {
        db.prepare(`UPDATE ${table} SET ${columns.map(c => `${c} = ?`)} WHERE id = ?`).run(...columns.map(c => v[c]), old.id)
        forget(kind, old.id)
        return [200, { id: old.id }]
      }
      const added = db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`).run(...columns.map(c => v[c]))
      return [200, { id: Number(added.lastInsertRowid) }]
    }
    if (method === 'DELETE') {
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(Number(body?.id))
      if (kind === 'checks') {
        db.prepare('DELETE FROM check_samples WHERE check_id = ?').run(Number(body?.id))
        for (const map of [last, failures, certificates, checked]) map.delete(Number(body?.id))
      }
      forget(kind, Number(body?.id))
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
