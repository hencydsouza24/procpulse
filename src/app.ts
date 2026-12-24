// Builds every module and starts the server.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { createAgentGateway } from './modules/agent/agent.gateway.ts'
import { createAlerts } from './modules/alert/alert.service.ts'
import { createAppController } from './modules/app/app.controller.ts'
import { createAppService } from './modules/app/app.service.ts'
import { createAuthController } from './modules/auth/auth.controller.ts'
import { createAuthService } from './modules/auth/auth.service.ts'
import { createOidc, type OidcOptions } from './modules/auth/oidc.service.ts'
import { createChecks } from './modules/check/check.service.ts'
import { createDashboardController } from './modules/dashboard/dashboard.controller.ts'
import { createDashboardService } from './modules/dashboard/dashboard.service.ts'
import { openDb, type DbOptions } from './modules/db/db.service.ts'
import { loadAssets } from './modules/http/assets.ts'
import { createRouter, sendJson } from './modules/http/router.ts'
import { createKeyController } from './modules/key/key.controller.ts'
import { createKeyService } from './modules/key/key.service.ts'
import { createLogService } from './modules/log/log.service.ts'
import { readLogs } from './modules/log/otlp.ts'
import { createMcp } from './modules/mcp/mcp.service.ts'
import { createMetricController } from './modules/metric/metric.controller.ts'
import { createMetricService } from './modules/metric/metric.service.ts'
import { readPoints } from './modules/metric/otlp.ts'
import { createMonitorController } from './modules/monitor/monitor.controller.ts'
import { createMonitor } from './modules/monitor/monitor.service.ts'
import { createNotifier, type SmtpOptions } from './modules/notification/notification.service.ts'
import { createWatchController } from './modules/notification/watch.controller.ts'
import { createReceiver } from './modules/otlp/otlp.controller.ts'
import { createStoreController } from './modules/store/store.controller.ts'
import { createStore } from './modules/store/store.service.ts'
import { createTokenController } from './modules/token/token.controller.ts'
import { createTokenService } from './modules/token/token.service.ts'
import { readSpans } from './modules/trace/otlp.ts'
import { createTraceController } from './modules/trace/trace.controller.ts'
import { createTraceService } from './modules/trace/trace.service.ts'
import { createUpdates } from './modules/update/update.service.ts'
import { createUserController } from './modules/user/user.controller.ts'
import { createUserService } from './modules/user/user.service.ts'
import { apiRoutes, publicRoutes, type Controllers } from './routes/index.ts'

export type Options = DbOptions & {
  publicKey: string; secretKey: string; port: number
  /** Creates the user admin when there are no users yet. */
  adminPassword?: string
  host?: string; publicUrl?: string; oidc?: OidcOptions; retentionDays?: number; smtp?: SmtpOptions
  /** Where to look for new releases; leave out to never ask. */
  releasesUrl?: string
  /** Only tests change these. */
  pagerDutyUrl?: string; traceSettleMs?: number
}

export async function start(opts: Options) {
  if (opts.oidc && !opts.publicUrl) throw new Error('OIDC needs the public URL, to build the redirect address')
  const assets = loadAssets()
  const helper = assets.get('/helper.mjs')

  const db = await openDb(opts)
  const users = createUserService(db)
  if (opts.adminPassword && !(await users.list()).length) await users.save('admin', opts.adminPassword, 'admin')
  const store = await createStore(db, { retentionDays: opts.retentionDays })
  const monitor = createMonitor(store, helper && createHash('sha256').update(helper.body).digest('hex'))
  const notifier = createNotifier(store, opts.smtp, opts.pagerDutyUrl)
  const metrics = await createMetricService(db, { retentionDays: opts.retentionDays })
  const alerts = await createAlerts(db, store, monitor, notifier, metrics)
  const checks = await createChecks(db, notifier)
  const keys = createKeyService(db, opts)
  const tokens = createTokenService(db)
  const traces = await createTraceService(db, { retentionDays: opts.retentionDays, settleMs: opts.traceSettleMs })
  const logs = createLogService(db, store, monitor)
  const receivers = new Map([
    ['/v1/logs', createReceiver(keys, body => logs.add(readLogs(body)))],
    ['/v1/traces', createReceiver(keys, body => traces.add(readSpans(body)))],
    ['/v1/metrics', createReceiver(keys, body => metrics.add(readPoints(body)))],
  ])
  const dashboards = createDashboardService(db, store, metrics)
  const mcp = createMcp({ store, monitor, tokens, traces, metrics, dashboards, rules: alerts.rules, checks })
  const updates = createUpdates(opts.releasesUrl)
  const oidc = opts.oidc && createOidc(opts.oidc, opts.publicUrl!.replace(/\/$/, '') + '/api/oidc/callback')
  const auth = createAuthService(db, users, name => oidc?.roleOf(name))

  const http = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const path = url.pathname
      if (path === '/mcp') return await mcp.handle(req, res)
      const receive = receivers.get(path)
      if (receive) return await receive(req, res)
      if (await route(req, res, url)) return
      // Page addresses belong to the UI's router; anything that looks like a file must exist.
      const isPage = !path.startsWith('/assets/') && !extname(path)
      const asset = req.method === 'GET' && assets.get(isPage ? '/index.html' : path)
      if (asset) return void res.writeHead(200, { 'content-type': asset.type }).end(asset.body)
      sendJson(res, 404, { msg: 'not found' })
    } catch (error) {
      console.error(error)
      if (!res.headersSent) sendJson(res, 500, { msg: 'something went wrong' })
      else res.end()
    }
  })
  const gateway = createAgentGateway(http, keys, monitor)

  const controllers: Controllers = {
    auth: createAuthController({ auth, users, oidc, isHttps: Boolean(opts.publicUrl?.startsWith('https:')) }),
    user: createUserController(users, oidc),
    key: createKeyController(keys, gateway, opts.publicUrl),
    token: createTokenController(tokens),
    monitor: createMonitorController(monitor),
    app: createAppController(createAppService(store, monitor)),
    store: createStoreController(store),
    dashboard: createDashboardController(dashboards),
    alert: createWatchController(alerts.rules),
    check: createWatchController(checks.checks),
    trace: createTraceController(traces),
    metric: createMetricController(metrics),
    logs,
    checks, notifier, updates, hasSso: Boolean(oidc),
  }
  const route = createRouter({ open: publicRoutes(controllers), api: apiRoutes(controllers), currentUser: auth.currentUser })

  await new Promise<void>(resolve => http.listen(opts.port, opts.host ?? '127.0.0.1', resolve))

  return {
    port: (http.address() as { port: number }).port,
    async close() {
      gateway.close()
      await mcp.close()
      await alerts.close()
      checks.close()
      updates.close()
      await new Promise<void>(resolve => {
        http.closeAllConnections()
        http.close(() => resolve())
      })
      // Socket close handlers run a moment later; they touch only memory.
      await traces.close()
      await metrics.close()
      await store.close()
      await db.close()
    },
  }
}
