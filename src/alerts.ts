// Alert rules, uptime checks and notifications.
import type { ApiHandler } from './api.ts'
import type { Monitor } from './monitor.ts'
import type { Event, Store } from './store.ts'

export function createAlerts(_store: Store, _monitor: Monitor) {
  return {
    onEvent(_event: Event) {},
    api: (() => undefined) as ApiHandler,
    close() {},
  }
}
