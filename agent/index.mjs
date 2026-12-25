// Loaded into an app with node --import procpulse-agent. Sends its requests and metrics to Procpulse,
// and under PM2 also links PM2 and starts the helper. Synchronous, so that require() of it works too.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire, register, registerHooks } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseEnv } from 'node:util'
import { isMainThread } from 'node:worker_threads'

const require = createRequire(import.meta.url)
const say = message => console.error(`[procpulse] ${message}`)
const manifest = path => { try { return JSON.parse(readFileSync(path, 'utf8')) ?? {} } catch { return {} } }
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

/** Whether the app, or whoever starts it, sets up tracing of its own. */
function hasOwnTelemetry() {
  if (/opentelemetry|otel|sentry|dd-trace|newrelic|elastic-apm/i.test([appEnv.NODE_OPTIONS, ...process.execArgv].join(' '))) return true
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    // Every one up to the root: in a monorepo the tracing can be listed further up. Taking an app for one that has its own does no harm, the reverse does.
    const { dependencies, devDependencies, optionalDependencies } = manifest(join(dir, 'package.json'))
    if (Object.keys({ ...dependencies, ...devDependencies, ...optionalDependencies }).some(name => /^(@opentelemetry\/(sdk-(node|trace.*)|auto-instrumentations-node)|@vercel\/otel|@langfuse\/otel|@sentry\/.+|dd-trace|newrelic|elastic-apm-node)$/.test(name))) return true
    if (dir === dirname(dir)) return false
  }
}

/**
 * Two OpenTelemetry setups in one process break each other: they meet in global names and in marks left on what they wrap.
 * This loads a copy with names of its own, and leaves the module cache as it was, so the app never meets it.
 */
function loadApart(load) {
  const setAside = () => Object.keys(require.cache).filter(path => /[\\/](@opentelemetry|import-in-the-middle)[\\/]/.test(path)).map(path => {
    const entry = [path, require.cache[path]]
    delete require.cache[path]
    return entry
  })
  const hooks = registerHooks({
    load(url, context, next) {
      const result = next(url, context)
      if (!url.includes('/@opentelemetry/') || !result.source) return result
      const source = String(result.source)
        .replace(/(Symbol\.for\(["'`])((?:io\.)?opentelemetry\.)/g, '$1procpulse.$2')
        .replace(/\b__(original|unwrap|wrapped|ot_middlewares)\b/g, '__procpulse_$1')
        // Express routers: a second wrapper only finds the routes inside when the first one leaves them visible.
        .replace('Object.defineProperty(patched, key, {', '$& enumerable: true,')
      return { ...result, source }
    },
  })
  const existing = setAside()
  try { return load() } finally {
    hooks.deregister()
    setAside()
    for (const [path, module] of existing) require.cache[path] = module
  }
}

// How OpenTelemetry marks the sending of its own reports, so that nobody traces that.
const SENDING = Symbol.for('OpenTelemetry SDK Context Key SUPPRESS_TRACING')
const appContext = () => globalThis[Symbol.for('opentelemetry.js.api.1')]?.context
const isAppSending = () => Boolean(appContext()?.active().getValue(SENDING))
const validId = id => /^[0-9a-f]{32}$/.test(id) && /[^0]/.test(id)

/** The same trace id as the app's own tracing gives the work at hand, so a trace found in its collector or its log lines can be looked up here. */
function sharedIds() {
  const ids = {
    next: undefined,
    generateTraceId() {
      const id = ids.next ?? appContext()?.active().getValue(Symbol.for('OpenTelemetry Context Key SPAN'))?.spanContext().traceId
      return validId(id) ? id : randomBytes(16).toString('hex')
    },
    generateSpanId: () => randomBytes(8).toString('hex'),
  }
  return ids
}

/**
 * Spans the app makes itself, such as those of AI calls, shown inside our requests: name, time and outcome only, as their attributes can hold prompts.
 * It listens in on the app's tracing and changes nothing there. Spans of instrumentation are left out, we have our own.
 */
function mirrorAppSpans(api, ids) {
  const tracer = api.trace.getTracer('app')
  const ours = new Map()
  const quietly = run => (...args) => { try { run(...args) } catch {} }
  const listener = {
    onStart: quietly(span => {
      if (/^@opentelemetry\/instrumentation-/.test(span.instrumentationScope?.name ?? span.instrumentationLibrary?.name)) return
      const { traceId, spanId } = span.spanContext()
      const parent = ours.get(traceId + (span.parentSpanContext?.spanId ?? span.parentSpanId))
      const before = ids.next
      ids.next = traceId
      try {
        ours.set(traceId + spanId, tracer.startSpan(span.name, { kind: span.kind, startTime: span.startTime }, parent ? api.trace.setSpan(api.context.active(), parent) : api.context.active()))
      } finally { ids.next = before }
      // A span that never ends must not stay here forever.
      if (ours.size > 10_000) ours.delete(ours.keys().next().value)
    }),
    onEnd: quietly(span => {
      const { traceId, spanId } = span.spanContext()
      const mine = ours.get(traceId + spanId)
      if (!mine) return
      ours.delete(traceId + spanId)
      mine.setStatus({ code: span.status.code })
      mine.end(span.endTime)
    }),
    forceFlush: async () => {},
    shutdown: async () => {},
  }
  // The app sets its tracing up after this file has run.
  let tries = 0
  const timer = setInterval(() => {
    const listeners = globalThis[Symbol.for('opentelemetry.js.api.1')]?.trace?.getDelegate?.()._activeSpanProcessor?._spanProcessors
    if (Array.isArray(listeners)) listeners.push(listener)
    if (Array.isArray(listeners) || ++tries > 240) clearInterval(timer)
  }, 250)
  timer.unref()
}

/** Marks what this exporter sends as such for the app's tracing too. */
function unseenByApp(exporter) {
  const send = exporter.export.bind(exporter)
  exporter.export = (...args) => {
    const context = appContext()
    return context ? context.with(context.active().setValue(SENDING, true), () => send(...args)) : send(...args)
  }
  return exporter
}

/** Beside the app's own tracing: same data for Procpulse, nothing the app or its collector could notice. */
function besideOwn(ids) {
  const { W3CTraceContextPropagator } = require('@opentelemetry/core')
  const w3c = new W3CTraceContextPropagator()
  const off = { enabled: false }
  return {
    // Outgoing trace headers belong to the app's own tracing.
    textMapPropagator: { inject() {}, extract: w3c.extract.bind(w3c), fields: () => [] },
    // What the app or its caller samples is about their collector.
    sampler: { shouldSample: () => ({ decision: 2 }), toString: () => 'All' },
    idGenerator: ids,
    instrumentations: {
      '@opentelemetry/instrumentation-http': { ignoreOutgoingRequestHook: isAppSending },
      '@opentelemetry/instrumentation-undici': { ignoreRequestHook: isAppSending },
      // These write trace ids into the app's log lines.
      '@opentelemetry/instrumentation-bunyan': off, '@opentelemetry/instrumentation-pino': off, '@opentelemetry/instrumentation-winston': off,
    },
  }
}

/** OTEL_ variables describe the app's own setup: its collector, that collector's key, its sampling. What must not be instrumented still counts. */
function withoutOtelEnv(run) {
  const hidden = Object.entries(process.env).filter(([name]) => /^OTEL_(?!NODE_(EN|DIS)ABLED_INSTRUMENTATIONS$)/.test(name))
  for (const [name] of hidden) delete process.env[name]
  try { return run() } finally { Object.assign(process.env, Object.fromEntries(hidden)) }
}

/** Apps written as ES modules are only traced through a loader hook. */
function traceImports(own) {
  const load = createRequire(require.resolve('@opentelemetry/instrumentation'))
  const hooks = load('import-in-the-middle/register-hooks.mjs')
  if (own) {
    // Older versions of Node only have a hook that cannot step aside.
    if (!hooks.supportsSyncHooks()) return
    // Reports to a list of our own, lib/register.js, so the app's instrumentation does not hear of it.
    globalThis[Symbol.for('procpulse.imports')] = load('import-in-the-middle/lib/register.js')
    const { resolveSync, loadSync } = load('import-in-the-middle/create-hook.mjs').createHook(import.meta)
    // Only one such hook can wrap a module. When the app has one, now or later, it goes first.
    let asking = false, appHasHook = false
    const askAgain = () => {
      asking = true
      try { appHasHook = import.meta.resolve('node:http').includes('iitm') } finally { asking = false }
      return appHasHook
    }
    registerHooks({
      resolve: (specifier, context, next) => asking || askAgain() ? next(specifier, context) : resolveSync(specifier, context, next),
      load: (url, context, next) => appHasHook ? next(url, context) : loadSync(url, context, next),
    })
  } else if (hooks.supportsSyncHooks()) hooks.register()
  else register('@opentelemetry/instrumentation/hook.mjs', import.meta.url)
}

function startTelemetry({ url, publicKey, secretKey }, own) {
  const ids = sharedIds()
  const { instrumentations, ...options } = own ? besideOwn(ids) : {}
  const { NodeSDK } = require('@opentelemetry/sdk-node')
  const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node')
  const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http')
  const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http')
  const { PeriodicExportingMetricReader } = require('@opentelemetry/sdk-metrics')
  const to = signal => ({ url: `${url}/v1/${signal}`, headers: { 'x-km-public': publicKey, 'x-km-secret': secretKey } })

  traceImports(own)

  new NodeSDK({
    serviceName: appEnv.OTEL_SERVICE_NAME || appEnv.name || undefined,
    traceExporter: unseenByApp(new OTLPTraceExporter(to('traces'))),
    metricReaders: [new PeriodicExportingMetricReader({ exporter: unseenByApp(new OTLPMetricExporter(to('metrics'))) })],
    // PM2 already delivers the app's output.
    logRecordProcessors: [],
    instrumentations: [getNodeAutoInstrumentations(instrumentations)],
    ...options,
  }).start()
  if (own) mirrorAppSpans(require('@opentelemetry/api'), ids)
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
  if (appEnv.PROCPULSE_OTEL === 'off') return
  if (hasOwnTelemetry()) withoutOtelEnv(() => loadApart(() => startTelemetry(connection, true)))
  else startTelemetry(connection, false)
}

// Monitoring never stops an app from starting.
if (isMainThread) try { start() } catch (error) { say(`off: ${error.message}`) }
