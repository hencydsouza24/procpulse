// Reads OpenTelemetry metrics (OTLP as JSON).
import { createHash } from 'node:crypto'
import { entriesOf, list, nanos, serviceOf } from '../otlp/otlp.ts'

export type Point = {
  service: string; name: string; unit: string; labels: string
  kind: 'gauge' | 'counter' | 'histogram'
  /** Milliseconds since 1970. */
  at: number
  /** For a histogram the sum of what was measured, and how many times. */
  value: number; count: number
  /** Set when the numbers are totals since start: which running total this belongs to. */
  running?: { key: string; start: number }
}

const CUMULATIVE = 2
/** Labels that can hold what a visitor typed, or who they are. */
const PRIVATE = new Set(['url.full', 'url.path', 'url.query', 'http.url', 'http.target', 'client.address', 'http.client_ip', 'net.peer.ip', 'user_agent.original', 'http.user_agent'])
const isPrivate = (name: string) => PRIVATE.has(name) || name.startsWith('enduser.') || name.startsWith('user.')
const millis = (value: unknown) => Number(nanos(value) / 1_000_000n)

function shapeOf(metric: any): { kind: Point['kind']; data: any } | undefined {
  if (metric?.gauge) return { kind: 'gauge', data: metric.gauge }
  const histogram = metric?.histogram ?? metric?.exponentialHistogram
  if (histogram) return { kind: 'histogram', data: histogram }
  if (metric?.sum) return { kind: metric.sum.isMonotonic ? 'counter' : 'gauge', data: metric.sum }
}

export function readPoints(body: any): Point[] {
  const points: Point[] = []
  for (const group of list(body?.resourceMetrics)) {
    const service = serviceOf(group)
    for (const m of list(group?.scopeMetrics).flatMap(scope => list(scope?.metrics))) {
      const shape = shapeOf(m)
      if (!shape || !m.name) continue
      const name = String(m.name).slice(0, 100)
      for (const p of list(shape.data.dataPoints)) {
        const value = Number(p?.asDouble ?? p?.asInt ?? p?.sum ?? NaN)
        const count = Number(p?.count ?? 1)
        const at = Math.min(millis(p?.timeUnixNano), Date.now())
        if (!Number.isFinite(value) || !Number.isFinite(count) || at <= 0) continue
        const start = millis(p.startTimeUnixNano)
        const labels = entriesOf(p.attributes).filter(([key]) => !isPrivate(key)).map(([key, v]) => `${key}=${v}`).sort().join(', ').slice(0, 200)
        const running = shape.kind !== 'gauge' && shape.data.aggregationTemporality === CUMULATIVE
          ? { start, key: createHash('sha1').update(JSON.stringify([group.resource?.attributes, name, p.attributes, start])).digest('base64') }
          : undefined
        points.push({ service, name, unit: String(m.unit ?? '').slice(0, 30), labels, kind: shape.kind, at, value, count, running })
      }
    }
  }
  return points
}
