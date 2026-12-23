// Alert rules: watches what servers report, sends messages and can act on the app.
import type { MetricService } from '../metric/metric.service.ts'
import type { Monitor } from '../monitor/monitor.service.ts'
import type { Channel, Notifier, Subject } from '../notification/notification.service.ts'
import { atLeast, createWatches } from '../notification/watch.service.ts'
import { addColumn } from '../store/addColumn.ts'
import type { Store } from '../store/store.service.ts'

/** servers and processes are JSON lists of names; an empty list means all. */
type Rule = Channel & { id: number; name: string; type: string; operator: string; threshold: number; cooldown: number; metric: string | null; servers: string; processes: string; action: string; hold: number }

const TICK_MS = 250
/** OpenTelemetry metrics change once a minute. */
const METRIC_TICK_MS = 1000
const LOOP_WINDOW_MS = 10 * 60 * 1000
const TYPES = ['process-down', 'server-offline', 'restart-loop', 'cpu', 'memory', 'exception', 'metric', 'otel-metric']
const ACTIONS = ['restart', 'reload', 'cpu-profile', 'heap-profile']
// An action can end the condition that fired it, so without a pause it could repeat forever.
const MIN_ACTION_COOLDOWN = 60
const COMPARE: Record<string, { says: string; test: (value: number, threshold: number) => boolean }> = {
  above: { says: 'at or above', test: (v, t) => v >= t },
  below: { says: 'at or below', test: (v, t) => v <= t },
  equal: { says: 'equal to', test: (v, t) => v === t },
}

const hasMetric = (type: string) => type === 'metric' || type === 'otel-metric'

function problem(v: any) {
  if (!TYPES.includes(v.type)) return 'unknown alert type'
  if (!Object.hasOwn(COMPARE, v.operator)) return 'compare with above, below or equal'
  if (v.action && !ACTIONS.includes(v.action)) return 'unknown action'
  if (v.action && v.type === 'server-offline') return 'an offline server cannot run an action'
  if (v.action && v.type === 'otel-metric') return 'a rule on an OpenTelemetry metric cannot run an action'
  if (v.action && !atLeast(v.cooldown, MIN_ACTION_COOLDOWN)) return `with an action, the cooldown must be ${MIN_ACTION_COOLDOWN} seconds or more`
  if (![v.threshold, v.cooldown, v.hold].every(n => atLeast(n, 0))) return 'threshold and waiting times must be numbers, 0 or more'
  if (hasMetric(v.type) && !v.metric) return 'give the metric name'
}

const covers = (list: string, name: string) => {
  const names = JSON.parse(list) as string[]
  return !names.length || names.includes(name)
}

export function createAlerts({ db, addEvent }: Store, monitor: Monitor, notifier: Notifier, metrics: MetricService) {
  db.exec('CREATE TABLE IF NOT EXISTS alert_rules (id INTEGER PRIMARY KEY, name TEXT, type TEXT, threshold REAL, cooldown REAL, webhook TEXT)')
  addColumn(db, 'alert_rules', 'metric', 'TEXT')
  addColumn(db, 'alert_rules', 'operator', "TEXT DEFAULT 'above'")
  addColumn(db, 'alert_rules', 'servers', "TEXT DEFAULT '[]'")
  addColumn(db, 'alert_rules', 'processes', "TEXT DEFAULT '[]'")
  addColumn(db, 'alert_rules', 'action', "TEXT DEFAULT ''")
  addColumn(db, 'alert_rules', 'hold', 'REAL DEFAULT 0')

  // Only exceptions that arrive from now on alert.
  let lastEvent = (db.prepare('SELECT MAX(rowid) AS id FROM events').get() as { id: number | null }).id ?? 0
  const newExceptions = db.prepare("SELECT rowid, server, process, pid AS processId, message FROM events WHERE type = 'exception' AND rowid > ? ORDER BY rowid")
  const restarts = new Map<string, { at: number; count: number }[]>()
  let closed = false

  const act = async (rule: Rule, { server, process, processId }: Subject) => {
    if (!rule.action) return
    const result = rule.action === 'restart' || rule.action === 'reload'
      ? await monitor.control(server, processId, rule.action)
      : monitor.profile(server, processId, rule.action === 'heap-profile' ? 'heap' : 'cpu', 10)
    if (closed) return
    addEvent({ at: Date.now(), server, process, processId, type: 'action', message: `${rule.action} by alert "${rule.name}": ${result.ok ? 'done' : 'failed, ' + (result.message ?? 'PM2 refused')}` })
  }

  const recentRestarts = (key: string, count: number) => {
    const seen = (restarts.get(key) ?? []).filter(r => Date.now() - r.at < LOOP_WINDOW_MS)
    if (seen.at(-1)?.count !== count) seen.push({ at: Date.now(), count })
    restarts.set(key, seen)
    return count - seen[0].count
  }

  const reportException = (rule: Rule, e: Subject & { message: string }) => {
    const subject = { server: e.server, process: e.process, processId: e.processId }
    if (notifier.reportMoment(`rule ${rule.id} ${e.server} ${e.process}`, rule, `${rule.name}: ${e.process} on ${e.server} threw: ${e.message}`, subject)) void act(rule, subject)
  }

  const checkMetric = (rule: Rule) => {
    const { says, test } = COMPARE[rule.operator]
    for (const s of metrics.lastMinute(rule.metric ?? '')) {
      if (!covers(rule.processes, s.service)) continue
      const per = s.kind === 'rate' ? ' per minute' : ''
      const text = `${rule.name}: ${rule.metric}${s.labels && ` (${s.labels})`} of ${s.service} ${says} ${rule.threshold}${per}, now ${Math.round(s.value * 100) / 100}`
      notifier.report(`rule ${rule.id} series ${s.id}`, test(s.value, rule.threshold), rule, text, { server: 'OpenTelemetry', process: s.service, processId: -1 })
    }
  }

  let metricsAt = 0
  const evaluate = () => {
    const exceptions = newExceptions.all(lastEvent) as (Subject & { rowid: number; message: string })[]
    lastEvent = exceptions.at(-1)?.rowid ?? lastEvent
    const rules = db.prepare('SELECT * FROM alert_rules WHERE NOT paused').all() as Rule[]
    for (const rule of rules) if (rule.type === 'exception') for (const e of exceptions) if (covers(rule.servers, e.server) && covers(rule.processes, e.process)) reportException(rule, e)
    if (Date.now() - metricsAt >= METRIC_TICK_MS) {
      metricsAt = Date.now()
      for (const rule of rules) if (rule.type === 'otel-metric') checkMetric(rule)
    }
    if (!rules.length) return
    for (const s of monitor.servers()) {
      for (const rule of rules) {
        if (rule.type === 'exception' || rule.type === 'otel-metric' || !covers(rule.servers, s.name)) continue
        if (rule.type === 'server-offline') {
          notifier.report(`rule ${rule.id} ${s.name}`, !s.online, rule, `${rule.name}: ${s.name} is offline`, { server: s.name, process: '', processId: -1 })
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
          if (notifier.report(key, failing, rule, `${rule.name}: ${p.name} on ${s.name} ${what}`, subject)) void act(rule, subject)
        }
      }
    }
  }
  const timer = setInterval(evaluate, TICK_MS)

  return {
    rules: createWatches(db, notifier, {
      table: 'alert_rules',
      key: 'rule',
      columns: ['type', 'threshold', 'cooldown', 'metric', 'operator', 'servers', 'processes', 'action', 'hold'],
      lists: ['servers', 'processes'],
      defaults: { hold: 0, threshold: 0, cooldown: 300, operator: 'above' },
      clean(v) { v.metric = hasMetric(v.type) ? String(v.metric ?? '').trim().slice(0, 100) : null },
      problem,
      // Handles what already arrived, so a new rule does not alert on it.
      beforeSave: evaluate,
    }),
    close() {
      closed = true
      clearInterval(timer)
    },
  }
}
