// Saved dashboards, shared by everyone who can sign in.
import type { Span } from '../../config/ranges.ts'
import type { Db } from '../db/db.service.ts'
import { ApiError } from '../errors/ApiError.ts'
import type { MetricService } from '../metric/metric.service.ts'
import type { Store } from '../store/store.service.ts'

/** For an OpenTelemetry metric: the service, the series and its labels. */
type Target = { server: string; id: number; name: string }
/** One metric per chart, so every line shares one unit and one axis. */
type Chart = { title: string; kind: 'line' | 'area'; metric: string; targets: Target[] }

const MAX_CHARTS = 12
const MAX_TARGETS = 5

/** The cleaned charts, or undefined when any of them is not valid. */
function clean(input: unknown): Chart[] | undefined {
  if (!Array.isArray(input) || input.length > MAX_CHARTS) return
  const charts = input.map((c): Chart => ({
    title: String(c?.title ?? '').trim().slice(0, 60),
    kind: c?.kind === 'area' ? 'area' : 'line',
    metric: String(c?.metric ?? '').slice(0, 110),
    targets: (Array.isArray(c?.targets) ? c.targets : []).map((t: any) => ({ server: String(t?.server), id: Number(t?.id), name: String(t?.name) })),
  }))
  const valid = charts.every(c => c.title && /^(cpu|memory|restarts|custom:.+|otel:.+)$/.test(c.metric)
    && c.targets.length > 0 && c.targets.length <= MAX_TARGETS && c.targets.every(t => Number.isInteger(t.id)))
  return valid ? charts : undefined
}

export function createDashboardService(db: Db, { series }: Store, metrics: MetricService) {
  const parse = (row: any) => ({ ...row, charts: JSON.parse(row.charts) as Chart[] })
  return {
    list: async () => (await db.all('SELECT * FROM dashboards ORDER BY name')).map(parse),
    /** One dashboard with the data its charts draw. */
    async read(id: number, span: Span) {
      const row = await db.get('SELECT * FROM dashboards WHERE id = ?', id)
      if (!row) throw new ApiError(404, 'no such dashboard')
      const { at, read } = series(span)
      const dashboard = parse(row)
      const charts = await Promise.all(dashboard.charts.map(async (c: Chart) => (c.metric.startsWith('otel:')
        ? { ...c, ...await metrics.describe(c.targets[0].id), series: (await metrics.read(c.targets.map(t => t.id), span)).values }
        : { ...c, series: await Promise.all(c.targets.map(t => read(t.server, t.id, t.name, c.metric))) })))
      return { ...dashboard, at, charts }
    },
    /** Adds one, or changes the one whose id is given. */
    async save(input: any) {
      const name = String(input?.name ?? '').trim().slice(0, 60)
      const charts = clean(input?.charts ?? [])
      if (!name) throw new ApiError(400, 'give the dashboard a name')
      if (!charts) throw new ApiError(400, `each chart needs a title, a metric and 1 to ${MAX_TARGETS} apps; a dashboard holds up to ${MAX_CHARTS} charts`)
      if (input.id === undefined) return await db.get<{ id: number }>('INSERT INTO dashboards (name, charts) VALUES (?, ?) RETURNING id', name, JSON.stringify(charts))
      const changes = await db.run('UPDATE dashboards SET name = ?, charts = ? WHERE id = ?', name, JSON.stringify(charts), Number(input.id))
      if (!changes) throw new ApiError(404, 'no such dashboard')
      return { id: Number(input.id) }
    },
    remove: (id: number) => db.run('DELETE FROM dashboards WHERE id = ?', id),
  }
}
export type DashboardService = ReturnType<typeof createDashboardService>
