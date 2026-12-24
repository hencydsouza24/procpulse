// An app is every process with the same name, on any server.
import type { Span } from '../../config/ranges.ts'
import { ApiError } from '../errors/ApiError.ts'
import type { Monitor } from '../monitor/monitor.service.ts'
import type { Store } from '../store/store.service.ts'

/** One chart has this many colours that can be told apart. */
const MAX_SHOWN = 5
const NO_ERRORS = { hour: 0, day: 0, week: 0 }

const total = (values: (number | undefined)[]) => {
  const known = values.filter(v => v !== undefined)
  return known.length ? known.reduce((a, b) => a + b, 0) : undefined
}

export function createAppService(store: Store, monitor: Monitor) {
  const instances = () => monitor.servers().flatMap(s => s.processes.map(p => ({ ...p, server: s.name, status: s.online ? p.status : 'server offline' })))
    .sort((a, b) => a.server.localeCompare(b.server) || a.id - b.id)
  type Instance = ReturnType<typeof instances>[number]

  /** Average answer time, where an instance that serves more requests weighs more. */
  const latency = (running: Instance[]) => {
    const parts = running.flatMap(p => ['HTTP', 'HTTPS'].flatMap(kind => {
      const time = p.metrics[`${kind} Mean Latency`]
      return time === undefined ? [] : [{ time, requests: p.metrics[kind] ?? 0 }]
    }))
    if (!parts.length) return
    const requests = total(parts.map(p => p.requests))!
    return requests ? total(parts.map(p => p.time * p.requests))! / requests : total(parts.map(p => p.time))! / parts.length
  }

  const summary = (name: string, all: Instance[], errors = NO_ERRORS) => {
    const running = all.filter(p => p.status === 'online')
    const delays = running.flatMap(p => p.metrics['Event Loop Latency'] ?? [])
    return {
      name, errors,
      instances: all.map(({ server, id, status }) => ({ server, id, status })),
      cpu: total(running.map(p => p.cpu)) ?? 0,
      memory: total(running.map(p => p.memory)) ?? 0,
      restarts: total(all.map(p => p.restarts)) ?? 0,
      requests: total(running.flatMap(p => [p.metrics.HTTP, p.metrics.HTTPS])),
      latency: latency(running),
      /** The slowest instance, since that is the one to look at. */
      eventLoop: delays.length ? Math.max(...delays) : undefined,
      environments: [...new Set(all.flatMap(p => p.environment ?? []))],
      versions: [...new Map(all.flatMap(p => (p.version ? [[JSON.stringify(p.version), p.version] as const] : []))).values()],
    }
  }

  return {
    async list() {
      const errors = await store.exceptionCounts()
      const apps = new Map<string, Instance[]>()
      for (const p of instances()) apps.set(p.name, [...(apps.get(p.name) ?? []), p])
      return [...apps].map(([name, all]) => summary(name, all, errors.get(name))).sort((a, b) => a.name.localeCompare(b.name))
    },
    /** One app with a line per instance for each metric. chosen holds "server/id", URL-encoded; the first few show when it is empty. */
    async read(name: string, span: Span, chosen: string[]) {
      const all = instances().filter(p => p.name === name)
      if (!all.length) throw new ApiError(404, 'no such app')
      const picked = all.filter(p => chosen.includes(encodeURIComponent(`${p.server}/${p.id}`)))
      const shown = (picked.length ? picked : all).slice(0, MAX_SHOWN)
      const { at, readAll } = store.series(span)
      const [errors, ...read] = await Promise.all([store.exceptionCounts(), ...shown.map(p => readAll(p.server, p.id, name))])
      const names = [...new Set(read.flatMap(m => [...m.keys()]))]
      return {
        ...summary(name, all, errors.get(name)), at,
        shown: shown.map(({ server, id }) => ({ server, id, name })),
        metrics: Object.fromEntries(names.map(m => [m, read.map(r => r.get(m) ?? at.map(() => null))])),
      }
    },
  }
}
export type AppService = ReturnType<typeof createAppService>
