// Log lines from apps that send them through OpenTelemetry, stored beside the ones from PM2.
import type { Monitor } from '../monitor/monitor.service.ts'
import type { Store } from '../store/store.service.ts'
import type { readLogs } from './otlp.ts'

/** Stands in the place of the server name. */
const SERVER = 'OpenTelemetry'

export function createLogService(store: Store, monitor: Monitor) {
  // Each app gets a number, so its lines are found the way a PM2 process's lines are.
  store.db.exec('CREATE TABLE IF NOT EXISTS log_apps (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)')
  const create = store.db.prepare('INSERT OR IGNORE INTO log_apps (name) VALUES (?)')
  const find = store.db.prepare('SELECT id FROM log_apps WHERE name = ?')
  return {
    add(groups: ReturnType<typeof readLogs>) {
      for (const { source, lines } of groups) {
        if (!lines.length || monitor.hasProcess(source)) continue
        create.run(source.service)
        const { id } = find.get(source.service) as { id: number }
        for (const line of lines) store.addLog({ ...line, server: SERVER, process: source.service, processId: id })
      }
    },
    /** The apps that still have lines. */
    apps: () => store.db.prepare('SELECT id, name FROM log_apps WHERE EXISTS (SELECT 1 FROM logs WHERE server = ? AND pid = log_apps.id) ORDER BY name').all(SERVER),
  }
}
export type LogService = ReturnType<typeof createLogService>
