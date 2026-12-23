// What Procpulse knows about connected servers, built from agent messages.
import jsonPatch from 'fast-json-patch'

export type Metrics = Record<string, number>
type Sample = { at: number; cpu: number; memory: number; restarts: number; metrics: Metrics }
type Server = { name: string; online: boolean; status?: any; history: Map<number, Sample[]> }
export type Event = { at: number; server: string; process: string; processId: number; type: 'event' | 'exception'; message: string; stack?: string }

// shortcut: one hour of samples and the last 200 events in memory, stored history arrives with ticket 07.
const SAMPLE_MS = 5000
const MAX_SAMPLES = 720
const MAX_EVENTS = 200

function metrics(monitor: Record<string, { value?: unknown }> = {}): Metrics {
  const result: Metrics = {}
  for (const [name, metric] of Object.entries(monitor)) {
    const value = Number(metric?.value)
    if (Number.isFinite(value)) result[name] = value
  }
  return result
}

const toProcess = (p: any) => ({
  id: p.pm_id, name: p.name, status: p.status, cpu: p.cpu, memory: p.memory,
  restarts: p.restart_time, startedAt: p.pm_uptime, mode: p.exec_mode,
  script: p.path, interpreter: p.interpreter, metrics: metrics(p.axm_monitor),
})
const processes = (server: Server) => (server.status?.data?.process ?? []).map(toProcess)

export function createMonitor() {
  const servers = new Map<string, Server>()
  const events: Event[] = []

  const sample = (server: Server) => {
    const at = Date.now()
    for (const p of processes(server)) {
      const samples = server.history.get(p.id) ?? []
      if (samples.length && at - samples.at(-1)!.at < SAMPLE_MS) continue
      samples.push({ at, cpu: p.cpu, memory: p.memory, restarts: p.restarts, metrics: p.metrics })
      if (samples.length > MAX_SAMPLES) samples.shift()
      server.history.set(p.id, samples)
    }
  }

  const record = (server: Server, type: Event['type'], payload: any, message: unknown, stack?: unknown) => {
    events.unshift({
      at: Number(payload.at) || Date.now(),
      server: server.name,
      process: String(payload.process?.name ?? 'unknown'),
      processId: Number(payload.process?.pm_id ?? -1),
      type,
      message: String(message).slice(0, 500),
      stack: typeof stack === 'string' ? stack.slice(0, 4000) : undefined,
    })
    events.length = Math.min(events.length, MAX_EVENTS)
  }

  return {
    connect(name: string) {
      const previous = servers.get(name)
      const server: Server = { name, online: true, status: previous?.status, history: previous?.history ?? new Map() }
      servers.set(name, server)
      return {
        receive(channel: string, payload: any) {
          if (channel === 'status' && payload?.data) server.status = payload
          else if (channel === 'status:patch' && server.status) {
            server.status = jsonPatch.applyPatch(server.status, payload, true, false).newDocument
          } else if (channel === 'process:event' && payload?.event) return record(server, 'event', payload, payload.event)
          else if (channel === 'process:exception' && payload?.data) {
            return record(server, 'exception', payload, payload.data.message, payload.data.stack)
          } else return
          sample(server)
        },
        disconnect() { server.online = false },
      }
    },

    servers: () => [...servers.values()].map(server => {
      const host = server.status?.data?.server ?? {}
      return {
        name: server.name,
        online: server.online,
        server: {
          hostname: host.hostname, platform: host.platform, uptime: host.uptime, load: host.loadavg,
          totalMemory: host.total_mem, nodeVersion: host.node_version, pm2Version: host.pm2_version,
        },
        processes: processes(server).map((p: any) => {
          const recent = (server.history.get(p.id) ?? []).slice(-60)
          return { ...p, recentCpu: recent.map(s => s.cpu), recentMemory: recent.map(s => s.memory) }
        }),
      }
    }),

    events: () => events,

    process(serverName: string, id: number) {
      const server = servers.get(serverName)
      const found = server && processes(server).find((p: any) => p.id === id)
      if (!server || !found) return
      return {
        server: serverName,
        online: server.online,
        process: found,
        history: server.history.get(id) ?? [],
        events: events.filter(e => e.server === serverName && e.processId === id),
      }
    },
  }
}
