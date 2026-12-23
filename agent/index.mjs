// Loaded into an app with node --import procpulse-agent. Sends its requests and metrics to Procpulse,
// and under PM2 also links PM2 and starts the helper. Synchronous, so that require() of it works too.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire, register } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseEnv } from 'node:util'
import { isMainThread } from 'node:worker_threads'

const require = createRequire(import.meta.url)
const say = message => console.error(`[procpulse] ${message}`)
const read = path => { try { return readFileSync(path, 'utf8') } catch { return '' } }
// In cluster mode PM2 unpacks this into the environment only after preloaded code has run.
const appEnv = { ...JSON.parse(process.env.pm2_env ?? '{}'), ...process.env }
const pm2Home = appEnv.PM2_HOME || join(homedir(), '.pm2')

/** The names PM2 itself uses, from the environment, else from .env, else what pm2 link saved. */
function findConnection() {
  const env = { ...parseEnv(read('.env')), ...appEnv }
  const publicKey = env.PM2_PUBLIC_KEY || env.KEYMETRICS_PUBLIC
  const secretKey = env.PM2_SECRET_KEY || env.KEYMETRICS_SECRET
  if (publicKey && secretKey && env.KEYMETRICS_NODE) return { url: env.KEYMETRICS_NODE, publicKey, secretKey, name: env.PM2_MACHINE_NAME }
  try {
    const saved = JSON.parse(read(join(pm2Home, 'agent.json5')))
    // PM2 Plus must never be sent this data.
    if (saved.public_key && saved.secret_key && !/keymetrics\.io|pm2\.io/.test(saved.info_node)) return { url: saved.info_node, publicKey: saved.public_key, secretKey: saved.secret_key }
  } catch {}
}

/** Two OpenTelemetry setups in one process break each other, so an app that has its own keeps it. */
function hasOwnTelemetry() {
  if (appEnv.PROCPULSE_OTEL) return appEnv.PROCPULSE_OTEL === 'off'
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    const file = join(dir, 'package.json')
    if (existsSync(file)) {
      try {
        return Object.keys(JSON.parse(read(file)).dependencies ?? {}).some(name => /^(@opentelemetry\/sdk-(node|trace.*)|@langfuse\/otel|@sentry\/.+|dd-trace|newrelic|elastic-apm-node)$/.test(name))
      } catch { return false }
    }
    if (dir === dirname(dir)) return false
  }
}

function startTelemetry({ url, publicKey, secretKey }) {
  const { NodeSDK } = require('@opentelemetry/sdk-node')
  const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node')
  const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http')
  const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http')
  const { PeriodicExportingMetricReader } = require('@opentelemetry/sdk-metrics')
  const to = signal => ({ url: `${url}/v1/${signal}`, headers: { 'x-km-public': publicKey, 'x-km-secret': secretKey } })

  // Apps written as ES modules are only traced through a loader hook.
  const hooks = createRequire(require.resolve('@opentelemetry/instrumentation'))('import-in-the-middle/register-hooks.mjs')
  if (hooks.supportsSyncHooks()) hooks.register()
  else register('@opentelemetry/instrumentation/hook.mjs', import.meta.url)

  new NodeSDK({
    serviceName: appEnv.OTEL_SERVICE_NAME || appEnv.name || undefined,
    traceExporter: new OTLPTraceExporter(to('traces')),
    metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(to('metrics')) })],
    // PM2 already delivers the app's output.
    logRecordProcessors: [],
    instrumentations: [getNodeAutoInstrumentations()],
  }).start()
}

/** PM2's own folder: its container script is what runs the app. */
function findPm2() {
  const container = [process.argv[1], ...Object.keys(require.cache)].find(path => /[\\/]lib[\\/]ProcessContainer(Fork)?\.js$/.test(path))
  return container && dirname(dirname(container))
}

function startSetup(connection) {
  const pm2 = findPm2()
  if (!pm2) return say('cannot find PM2 from this app, so controls and server CPU are off')
  // A clean environment: whatever this process has would be copied into the helper's, secrets included.
  const { PATH, HOME, USERPROFILE } = process.env
  const child = spawn(process.execPath, [join(import.meta.dirname, 'setup.mjs')], {
    detached: true, stdio: ['pipe', 'ignore', 'pipe'], env: { PATH, HOME, USERPROFILE, PM2_HOME: pm2Home },
  })
  child.on('error', error => say(error.message))
  child.stdin.on('error', () => {})
  // Not inherited: in cluster mode PM2 only logs what the app itself writes.
  child.stderr.on('data', text => process.stderr.write(text)).unref()
  child.stdin.end(JSON.stringify({ pm2, ...connection }))
  child.unref()
}

function start() {
  const connection = findConnection()
  if (!connection) return say('off: set PM2_PUBLIC_KEY, PM2_SECRET_KEY and KEYMETRICS_NODE')
  connection.url = connection.url.replace(/\/+$/, '')
  if (appEnv.pm_id !== undefined) setTimeout(startSetup, 2000, connection).unref()
  if (!hasOwnTelemetry()) startTelemetry(connection)
  else if (appEnv.PROCPULSE_OTEL !== 'off') say('this app has its own tracing, so it was left alone. PROCPULSE_OTEL=on overrides that.')
}

// Monitoring never stops an app from starting.
if (isMainThread) try { start() } catch (error) { say(`off: ${error.message}`) }
