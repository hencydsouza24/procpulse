// Saved dashboards, shared by everyone who can sign in.
import { RANGES, type ApiHandler } from './api.ts'
import type { Store } from './store.ts'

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
  const valid = charts.every(c => c.title && /^(cpu|memory|restarts|custom:.+)$/.test(c.metric)
    && c.targets.length > 0 && c.targets.length <= MAX_TARGETS && c.targets.every(t => Number.isInteger(t.id)))
  return valid ? charts : undefined
}

export function createDashboards({ db, series }: Store): ApiHandler {
  db.exec('CREATE TABLE IF NOT EXISTS dashboards (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, charts TEXT)')
  const parse = (row: any) => ({ ...row, charts: JSON.parse(row.charts) as Chart[] })

  return ({ method, path, url, body }) => {
    if (method === 'GET' && path === '/api/dashboard') {
      const row = db.prepare('SELECT * FROM dashboards WHERE id = ?').get(Number(url.searchParams.get('id')))
      if (!row) return [404, { msg: 'no such dashboard' }]
      const range = RANGES[url.searchParams.get('range') ?? '1h'] ?? RANGES['1h']
      const { at, read } = series(range)
      const dashboard = parse(row)
      return [200, { ...dashboard, at, charts: dashboard.charts.map((c: Chart) => ({ ...c, series: c.targets.map(t => read(t.server, t.id, t.name, c.metric)) })) }]
    }
    if (path !== '/api/dashboards') return
    if (method === 'GET') return [200, db.prepare('SELECT * FROM dashboards ORDER BY name').all().map(parse)]
    if (method === 'DELETE') {
      db.prepare('DELETE FROM dashboards WHERE id = ?').run(Number(body?.id))
      return [200, {}]
    }
    if (method === 'POST') {
      const name = String(body?.name ?? '').trim().slice(0, 60)
      const charts = clean(body?.charts ?? [])
      if (!name) return [400, { msg: 'give the dashboard a name' }]
      if (!charts) return [400, { msg: `each chart needs a title, a metric and 1 to ${MAX_TARGETS} apps; a dashboard holds up to ${MAX_CHARTS} charts` }]
      if (body.id !== undefined) {
        const { changes } = db.prepare('UPDATE dashboards SET name = ?, charts = ? WHERE id = ?').run(name, JSON.stringify(charts), Number(body.id))
        return changes ? [200, { id: Number(body.id) }] : [404, { msg: 'no such dashboard' }]
      }
      return [200, { id: Number(db.prepare('INSERT INTO dashboards (name, charts) VALUES (?, ?)').run(name, JSON.stringify(charts)).lastInsertRowid) }]
    }
  }
}
