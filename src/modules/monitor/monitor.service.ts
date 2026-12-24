// Connected servers: what they report, and the commands sent back to them.
import jsonPatch from 'fast-json-patch'
import type { Span } from '../../config/ranges.ts'
import { ApiError } from '../errors/ApiError.ts'
import type { Metrics, Store, Event } from '../store/store.service.ts'

export type Send = (message: unknown) => void
export type Host = { cpu: number; memoryUsed: number; memoryTotal: number; diskUsed: number; diskTotal: number }
export type Result = { ok: boolean; message?: string; data?: unknown }
type Server = { name: string; online: boolean; offlineSince?: number; status?: any; processes: Process[]; info?: ReturnType<typeof toInfo>; send?: Send; helper?: Send; helperHash?: string; host?: Host; sampled: Map<number, number>; recent: Map<number, { cpu: number; memory: number }[]> }

const SAMPLE_MS = 10_000
const RECENT = 60
const COMMAND_MS = 15_000
// PM2 stops streaming logs two minutes after it was last asked to.
const LOG_RENEW_MS = 60_000

function metrics(monitor: Record<string, { value?: unknown; unit?: unknown }> = {}): Metrics {
  const result: Metrics = {}
  for (const [name, metric] of Object.entries(monitor)) {
    const value = Number(metric?.value)
    // PM2 labels its web traffic meters req/min, but they count per second.
    const scale = (name === 'HTTP' || name === 'HTTPS') && metric.unit === 'req/min' ? 60 : 1
    if (Number.isFinite(value)) result[name] = Math.round(value * scale * 100) / 100
  }
  return result
}

// The repository address is left out, because it can hold a password.
const version = (v: any) => v?.revision
  ? { branch: String(v.branch ?? '').slice(0, 100), revision: String(v.revision).slice(0, 40), hasChanges: Boolean(v.unstaged) }
  : undefined

// A server can report anything, so each value gets the type that readers expect. Left out when it is missing or no number.
const text = (v: unknown) => (v == null ? undefined : String(v)) as string
const number = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? undefined : Number(v)) as number

const toInfo = (host: any) => ({
  hostname: text(host?.hostname), platform: text(host?.platform), uptime: number(host?.uptime), load: Array.isArray(host?.loadavg) ? host.loadavg.map(number) as number[] : undefined,
  totalMemory: number(host?.total_mem), nodeVersion: text(host?.node_version), pm2Version: text(host?.pm2_version),
})

const toProcess = (p: any) => ({
  id: number(p.pm_id), name: text(p.name), status: text(p.status), cpu: number(p.cpu), memory: number(p.memory),
  restarts: number(p.restart_time), startedAt: number(p.pm_uptime), mode: text(p.exec_mode),
  script: text(p.path), interpreter: text(p.interpreter), environment: p.node_env ? String(p.node_env).slice(0, 60) : undefined, version: version(p.versioning), metrics: metrics(p.axm_monitor),
  actions: (p.axm_actions ?? []).filter((a: any) => a.action_type === 'custom').map((a: any) => String(a.action_name)) as string[],
})
export type Process = ReturnType<typeof toProcess>

// An app's action can return anything, of any size.
const capped = (value: unknown) => {
  const json = JSON.stringify(value) ?? ''
  return json.length > 4000 ? json.slice(0, 4000) : value
}

const ANSI = /\x1b\[[0-9;]*m/g

export function createMonitor(store: Store, helperHash?: string) {
  const servers = new Map<string, Server>()
  const waiting = new Map<string, (result: Result) => void>()
  let nextCommand = 0

  const server = (name: string) => {
    let found = servers.get(name)
    if (!found) servers.set(name, found = { name, online: false, processes: [], sampled: new Map(), recent: new Map() })
    return found
  }
  /** Reads all of a report before keeping any of it, so a malformed one throws here and changes nothing. */
  const keep = (s: Server, status: any) => {
    const processes: Process[] = (status?.data?.process ?? []).map(toProcess)
    Object.assign(s, { status, processes, info: toInfo(status?.data?.server) })
    sample(s)
  }

  const sample = (s: Server) => {
    const at = Date.now()
    for (const p of s.processes) {
      if (at - (s.sampled.get(p.id) ?? 0) < SAMPLE_MS) continue
      s.sampled.set(p.id, at)
      store.addSample(s.name, p.id, p.name, { at, cpu: p.cpu, memory: p.memory, restarts: p.restarts, metrics: p.metrics }, p.status === 'online')
      const recent = s.recent.get(p.id) ?? []
      recent.push({ cpu: p.cpu, memory: p.memory })
      if (recent.length > RECENT) recent.shift()
      s.recent.set(p.id, recent)
    }
  }

  const record = (event: Event) => store.addEvent(event)
  const fromAgent = (s: Server, type: Event['type'], payload: any, message: unknown, stack?: unknown) => record({
    at: Number(payload.at) || Date.now(),
    server: s.name,
    process: String(payload.process?.name ?? 'unknown'),
    processId: Number(payload.process?.pm_id ?? -1),
    type,
    message: String(message).slice(0, 500),
    stack: typeof stack === 'string' ? stack.slice(0, 4000) : undefined,
  })

  const settle = (key: string, result: Result) => {
    waiting.get(key)?.(result)
    waiting.delete(key)
  }
  const command = (key: string, send: () => void, timeout = COMMAND_MS) => new Promise<Result>(resolve => {
    if (waiting.has(key)) return resolve({ ok: false, message: 'the same command is already running' })
    const timer = setTimeout(() => settle(key, { ok: false, message: 'the server did not answer' }), timeout)
    waiting.set(key, result => {
      clearTimeout(timer)
      resolve(result)
    })
    send()
  })

  function receive(s: Server, channel: string, payload: any) {
    switch (channel) {
      case 'status':
        if (payload?.data) keep(s, payload)
        return
      case 'status:patch':
        if (s.status) keep(s, jsonPatch.applyPatch(s.status, payload, true, false).newDocument)
        return
      case 'logs':
        if (typeof payload?.data !== 'string') return
        return store.addLog({
          at: Number(payload.at) || Date.now(), server: s.name,
          process: String(payload.process?.name ?? 'unknown'), processId: Number(payload.process?.pm_id ?? -1),
          stream: payload.log_type === 'err' ? 'err' : 'out',
          line: payload.data.replace(ANSI, '').trimEnd().slice(0, 4000),
        })
      case 'process:event':
        if (payload?.event) fromAgent(s, 'event', payload, payload.event)
        return
      case 'process:exception':
        if (payload?.data) fromAgent(s, 'exception', payload, payload.data.message, payload.data.stack)
        return
      // The reply body of a restart can contain the app's whole environment: only the outcome is kept.
      case 'trigger:pm2:result':
        return settle(`${s.name} pm2 ${payload?.meta?.method_name} ${payload?.meta?.app_name}`, { ok: !payload?.ret?.err })
      case 'axm:reply':
        return settle(`${s.name} action ${payload?.data?.action_name} ${payload?.process?.pm_id}`, { ok: true, data: capped(payload?.data?.return) })
      case 'trigger:action:failure':
        return settle(`${s.name} action ${payload?.action_name} ${payload?.id}`, { ok: false, message: 'the action failed' })
      case 'profilings': {
        const data = payload?.data
        if (typeof data?.data === 'string' && data.data.length) {
          store.addProfile(s.name, String(payload.process?.name ?? 'unknown'), String(data.type ?? 'profile'), data.data)
        }
      }
    }
  }

  const viaHelper = async (name: string, processId: number, action: string, settings?: unknown): Promise<Result> => {
    const s = servers.get(name)
    const target = s?.processes.find(p => p.id === processId)
    if (!s?.online || !target) return { ok: false, message: 'no such process on a connected server' }
    if (!s.helper) return { ok: false, message: `${action} needs the Procpulse helper on this server` }
    const id = ++nextCommand
    const result = await command(`${name} helper ${id}`, ()=> s.helper!({ id, action, processId, processName: target.name, settings }))
    return result.message === 'not allowed' ? { ok: false, message: 'the helper on this server is too old, download it again' } : result
  }

  return {
    /** Runs what someone asked for and leaves a trace of who did it. */
    async audited(who: string, name: string, processId: number, what: string, run: () => Result | Promise<Result>): Promise<Result> {
      // Looked up first, because a deleted process has no name afterwards.
      const s = servers.get(name)
      const process = s?.processes.find(p => p.id === processId)?.name ?? 'unknown'
      const result = await run()
      record({ at: Date.now(), server: name, process, processId, type: 'action', message: `${what} by ${who}: ${result.ok ? 'done' : 'failed, ' + (result.message ?? 'PM2 refused')}` })
      return result
    },
    /** Whether PM2 on a connected server runs this app, and so already delivers its output. */
    hasProcess: ({ service, host, pid }: { service: string; host: string; pid: number }) => [...servers.values()].some(s => {
      const { server, process } = s.status?.data ?? {}
      return s.online && (process ?? []).some((p: any) => p.name === service || (p.pid === pid && server?.hostname === host))
    }),
    settings: (name: string, processId: number) => viaHelper(name, processId, 'settings'),
    configure: (name: string, processId: number, settings: unknown) => viaHelper(name, processId, 'configure', settings),
    agent(name: string, send: Send) {
      const s = server(name)
      Object.assign(s, { online: true, offlineSince: undefined, send })
      const startLogging = () => send({ channel: 'trigger:pm2:action', payload: { method_name: 'startLogging', parameters: {} } })
      startLogging()
      const logs = setInterval(startLogging, LOG_RENEW_MS)
      return {
        receive: (channel: string, payload: any) => receive(s, channel, payload),
        close() {
          clearInterval(logs)
          // A newer connection for this server may already have taken over.
          if (s.send === send) Object.assign(s, { online: false, offlineSince: Date.now(), send: undefined })
        },
      }
    },
    helper(name: string, send: Send) {
      const s = server(name)
      Object.assign(s, { helper: send, helperHash: undefined })
      return {
        receive(message: any) {
          if (message?.type === 'hello') s.helperHash = String(message.hash)
          else if (message?.type === 'host') {
            const n = (v: unknown) => Number(v) || 0
            s.host = { cpu: n(message.cpu), memoryUsed: n(message.memoryUsed), memoryTotal: n(message.memoryTotal), diskUsed: n(message.diskUsed), diskTotal: n(message.diskTotal) }
            const share = (used: number, total: number) => (total ? (100 * used) / total : 0)
            store.addHostSample(name, s.host.cpu, share(s.host.memoryUsed, s.host.memoryTotal), share(s.host.diskUsed, s.host.diskTotal))
          } else if (message?.type === 'result') {
            settle(`${name} helper ${message.id}`, { ok: Boolean(message.ok), message: message.message && String(message.message).slice(0, 300), data: capped(message.data) })
          }
        },
        close() {
          if (s.helper === send) Object.assign(s, { helper: undefined, host: undefined })
        },
      }
    },

    async control(name: string, processId: number, action: string): Promise<Result> {
      const s = servers.get(name)
      const target = s?.processes.find(p => p.id === processId)
      if (!s?.online || !target) return { ok: false, message: 'no such process on a connected server' }
      if (action === 'restart' || action === 'reload' || action === 'reset' || action === 'start') {
        // Restarting a stopped process starts it, which the agent allows.
        const method = action === 'start' ? 'restart' : action
        return command(`${name} pm2 ${method} ${processId}`, () =>
          s.send!({ channel: 'trigger:pm2:action', payload: { method_name: method, parameters: { name: processId } } }))
      }
      if (action === 'stop' || action === 'delete') return viaHelper(name, processId, action)
      return { ok: false, message: 'unknown action' }
    },

    async action(name: string, processId: number, actionName: string): Promise<Result> {
      const s = servers.get(name)
      const target = s?.processes.find(p => p.id === processId)
      if (!s?.online || !target?.actions.includes(actionName)) return { ok: false, message: 'no such action' }
      return command(`${name} action ${actionName} ${processId}`, () =>
        s.send!({ channel: 'trigger:action', payload: { action_name: actionName, process_id: processId, app_name: target.name } }))
    },

    profile(name: string, processId: number, type: 'cpu' | 'heap', seconds: number): Result {
      const s = servers.get(name)
      const target = s?.processes.find(p => p.id === processId)
      if (!s?.online || !target) return { ok: false, message: 'no such process on a connected server' }
      const action = type === 'cpu' ? 'km:cpu:profiling' : 'km:heap:sampling'
      const trigger = (step: string, opts = {}) =>
        s.send?.({ channel: 'trigger:action', payload: { action_name: `${action}:${step}`, process_id: processId, app_name: target.name, opts } })
      trigger('start', { timeout: seconds * 1000 })
      setTimeout(() => trigger('stop'), seconds * 1000).unref()
      return { ok: true, message: 'The profile appears in the list when it finishes. The app needs @pm2/io.' }
    },

    /** Forgets a server that is gone. One that connects again comes back. */
    async remove(name: string, deleteHistory: boolean) {
      const s = servers.get(name)
      if (!s) throw new ApiError(404, 'no such server')
      if (s.online || s.helper) throw new ApiError(409, 'it is still connected')
      servers.delete(name)
      if (deleteHistory) await store.removeServer(name)
    },

    servers: () => [...servers.values()].filter(s => s.status).map(s => ({
      name: s.name,
      online: s.online,
      offlineSince: s.offlineSince,
      hasHelper: Boolean(s.helper),
      // Helpers from before this check never say hello, so they count as outdated.
      helperOutdated: Boolean(s.helper) && s.helperHash !== helperHash,
      host: s.host,
      server: s.info!,
      processes: s.processes.map(p => {
        const recent = s.recent.get(p.id) ?? []
        return { ...p, recentCpu: recent.map(r => r.cpu), recentMemory: recent.map(r => r.memory) }
      }),
    })),

    async process(name: string, processId: number, span: Span) {
      const s = servers.get(name)
      const found = s?.processes.find(p => p.id === processId)
      if (!s || !found) return
      const [history, events] = await Promise.all([store.history(name, processId, found.name, span), store.events(50, { server: name, pid: processId })])
      return { server: name, online: s.online, hasHelper: Boolean(s.helper), process: found, history, events }
    },
  }
}
export type Monitor = ReturnType<typeof createMonitor>