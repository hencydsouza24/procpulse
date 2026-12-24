// Every API address in one place. Reading needs a login; changing anything needs an admin, which the router enforces.
import type { createAppController } from '../modules/app/app.controller.ts'
import type { createAuthController } from '../modules/auth/auth.controller.ts'
import type { createChecks } from '../modules/check/check.service.ts'
import type { createDashboardController } from '../modules/dashboard/dashboard.controller.ts'
import { adminOnly, type PublicContext, type Routes } from '../modules/http/router.ts'
import type { createKeyController } from '../modules/key/key.controller.ts'
import type { LogService } from '../modules/log/log.service.ts'
import type { createMetricController } from '../modules/metric/metric.controller.ts'
import type { createMonitorController } from '../modules/monitor/monitor.controller.ts'
import type { Notifier } from '../modules/notification/notification.service.ts'
import type { createWatchController } from '../modules/notification/watch.controller.ts'
import type { createStoreController } from '../modules/store/store.controller.ts'
import type { createTokenController } from '../modules/token/token.controller.ts'
import type { createTraceController } from '../modules/trace/trace.controller.ts'
import type { Updates } from '../modules/update/update.service.ts'
import type { createUserController } from '../modules/user/user.controller.ts'

type Watch = ReturnType<typeof createWatchController>
export type Controllers = {
  auth: ReturnType<typeof createAuthController>
  user: ReturnType<typeof createUserController>
  key: ReturnType<typeof createKeyController>
  token: ReturnType<typeof createTokenController>
  monitor: ReturnType<typeof createMonitorController>
  app: ReturnType<typeof createAppController>
  store: ReturnType<typeof createStoreController>
  dashboard: ReturnType<typeof createDashboardController>
  trace: ReturnType<typeof createTraceController>
  metric: ReturnType<typeof createMetricController>
  logs: LogService
  alert: Watch
  check: Watch
  checks: Awaited<ReturnType<typeof createChecks>>
  notifier: Notifier
  updates: Updates
  hasSso: boolean
}

const watchRoutes = (path: string, watch: Watch): Routes => ({
  [`GET ${path}`]: watch.list,
  [`POST ${path}`]: watch.save,
  [`DELETE ${path}`]: watch.remove,
  [`POST ${path}/pause`]: watch.pause,
  [`POST ${path}/test`]: watch.test,
})

/** Open to anyone who can reach the server. */
export const publicRoutes = ({ auth, key, checks, hasSso }: Controllers): Routes<PublicContext> => ({
  'POST /api/node/verifyPM2': key.verify,
  'POST /api/login': auth.login,
  'POST /api/logout': auth.logout,
  'GET /api/auth': auth.methods,
  'GET /api/status': async () => [200, await checks.publicStatus()],
  ...(hasSso && {
    'GET /api/oidc/login': auth.ssoStart,
    'GET /api/oidc/callback': auth.ssoFinish,
  }),
})

export const apiRoutes = ({ auth, user, key, token, monitor, app, store, dashboard, trace, metric, logs, alert, check, checks, notifier, updates }: Controllers): Routes => ({
  'GET /api/me': auth.me,
  'GET /api/version': () => [200, updates.version()],

  'GET /api/users': adminOnly(user.list),
  'POST /api/users': user.save,
  'DELETE /api/users': user.remove,

  'GET /api/keys': adminOnly(key.list),
  'POST /api/keys': key.create,
  'DELETE /api/keys': key.remove,

  'GET /api/tokens': adminOnly(token.list),
  'POST /api/tokens': token.create,
  'DELETE /api/tokens': token.remove,

  'GET /api/servers': monitor.servers,
  'DELETE /api/servers': monitor.remove,
  'GET /api/process': monitor.process,
  'POST /api/control': monitor.control,
  'GET /api/config': adminOnly(monitor.settings),
  'POST /api/config': monitor.configure,
  'POST /api/action': monitor.action,
  'POST /api/profile': monitor.profile,

  'GET /api/apps': app.list,
  'GET /api/app': app.read,

  'GET /api/events': store.events,
  'GET /api/trends': store.trends,
  'GET /api/issues': store.issues,
  'GET /api/logs': store.logs,
  'GET /api/log-apps': async () => [200, await logs.apps()],
  'GET /api/profiles': store.profiles,
  'GET /api/profile': adminOnly(store.downloadProfile),
  'DELETE /api/profile': store.removeProfile,

  'GET /api/operations': trace.operations,
  'GET /api/map': trace.map,
  'GET /api/traces': trace.list,
  'GET /api/trace': trace.read,

  'GET /api/metrics': metric.list,
  'GET /api/metric': metric.read,

  'GET /api/dashboards': dashboard.list,
  'GET /api/dashboard': dashboard.read,
  'POST /api/dashboards': dashboard.save,
  'DELETE /api/dashboards': dashboard.remove,

  ...watchRoutes('/api/alerts', alert),
  ...watchRoutes('/api/checks', check),
  'GET /api/check': async ({ number, span }) => [200, { points: await checks.history(number('id') ?? NaN, span('24h')) }],
  'GET /api/channels': () => [200, { email: notifier.hasEmail }],
})
