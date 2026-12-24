// Log lines from apps that send them through OpenTelemetry, stored beside the ones from PM2.
import type { Monitor } from '../monitor/monitor.service.ts'
import type { Db } from '../db/db.service.ts'
import type { Store } from '../store/store.service.ts'
import type { readLogs } from './otlp.ts'

/** Stands in the place of the server name. */
const SERVER = 'OpenTelemetry'

export function createLogService(db: Db, store: Store, monitor: Monitor) {
  // Each app gets a number, so its lines are found the way a PM2 process's lines are.
  const ids = new Map<string, number>()
  const idOf = async (name: string) => {
    const known = ids.get(name)
    if (known) return known
    const row = await db.get<{ id: number }>('INSERT INTO log_apps (name) VALUES (?) ON CONFLICT (name) DO UPDATE SET name = excluded.name RETURNING id', name)
    ids.set(name, row!.id)
    return row!.id
  }
  return {
    async add(groups: ReturnType<typeof readLogs>) {
      for (const { source, lines } of groups) {
        if (!lines.length || monitor.hasProcess(source)) continue
        const id = await idOf(source.service)
        for (const line of lines) store.addLog({ ...line, server: SERVER, process: source.service, processId: id })
      }
    },
    /** The apps that still have lines. */
    async apps() {
      await db.flush()
      return db.all('SELECT id, name FROM log_apps WHERE EXISTS (SELECT 1 FROM logs WHERE server = ? AND pid = log_apps.id) ORDER BY name', SERVER)
    },
  }
}
export type LogService = ReturnType<typeof createLogService>
