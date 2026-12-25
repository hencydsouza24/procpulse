import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boot } from './helpers.ts'

const root = join(import.meta.dirname, '..')

/** Real PM2 with its own home, and the package as npm would install it. */
function machine(t: any) {
  const dir = mkdtempSync(join(tmpdir(), 'pp-'))
  const modules = join(dir, 'node_modules')
  mkdirSync(join(modules, 'procpulse-agent'), { recursive: true })
  symlinkSync(join(root, 'node_modules/@opentelemetry'), join(modules, '@opentelemetry'))
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--json', '--silent', '--pack-destination', dir], { cwd: join(root, 'agent'), encoding: 'utf8' }))
  execFileSync('tar', ['xzf', join(dir, filename), '--strip-components=1', '-C', join(modules, 'procpulse-agent')])
  const { PATH, HOME } = process.env
  const pm2 = (...args: string[]) => execFileSync(process.execPath, [join(root, 'node_modules/pm2/bin/pm2'), ...args], { cwd: dir, env: { PATH, HOME, PM2_HOME: join(dir, '.pm2') }, encoding: 'utf8' })
  t.after(() => { pm2('kill'); rmSync(dir, { recursive: true, force: true }) })
  const logs = () => { const file = join(dir, 'err.log'); return existsSync(file) ? readFileSync(file, 'utf8') : '' }
  return { dir, pm2, logs, list: () => { const out = pm2('jlist'); return JSON.parse(out.slice(out.indexOf('[{'))) as any[] } }
}

async function within<T>(seconds: number, read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < seconds * 2; i++) {
    // Waits first: starting PM2 blocks this process, and meanwhile the server may have closed the connection.
    await new Promise(resolve => setTimeout(resolve, 500))
    const value = await read()
    if (ok(value)) return value
  }
  assert.fail('not reached: ' + JSON.stringify(await read()))
}

const server = "http.createServer((q, s) => s.end('ok')).listen(0, function () { setInterval(() => http.get({ port: this.address().port, path: '/hello' }, r => r.resume()), 500) })"

test('the package, a .env and one line of PM2 config turn everything on', { timeout: 90_000 }, async t => {
  const app = await boot(t)
  const m = machine(t)
  writeFileSync(join(m.dir, '.env'), `PM2_PUBLIC_KEY=pub\nPM2_SECRET_KEY=sec\nPM2_MACHINE_NAME=box\nKEYMETRICS_NODE=${app.url}/\nOTHER_SECRET=hunter2\n`)
  writeFileSync(join(m.dir, 'shop.mjs'), "import http from 'node:http'\n" + server)
  writeFileSync(join(m.dir, 'ecosystem.config.json'), JSON.stringify({ apps: [{ name: 'shop', script: 'shop.mjs', node_args: '--import procpulse-agent', instances: 2, exec_mode: 'cluster', error_file: 'err.log', env: { SHOP_SECRET: 'hunter3' } }] }))
  m.pm2('start', 'ecosystem.config.json')

  const [box] = await within(40, () => app.read('/api/servers'), s => s[0]?.hasHelper && !s[0].helperOutdated && s[0].processes.filter((p: any) => p.name === 'shop').length === 2)
  assert.equal(box.name, 'box')
  const { services } = await within(30, () => app.read('/api/operations'), o => o.services?.length)
  assert.ok(JSON.stringify(services).includes('shop'))

  const helpers = m.list().filter(p => p.name === 'procpulse-helper')
  assert.equal(helpers.length, 1)
  // pm2-runtime ignores modules when it decides whether the container is still doing something.
  assert.ok(helpers[0].pm2_env.pmx_module)
  assert.ok(!/hunter[23]/.test(JSON.stringify(helpers[0])))
  assert.ok(!m.logs().includes('sec\n'))

  m.pm2('restart', 'shop')
  await new Promise(resolve => setTimeout(resolve, 6000))
  assert.equal(m.list().find(p => p.name === 'procpulse-helper').pid, helpers[0].pid)
})

test('an app with its own OpenTelemetry reports to both, and its own collector notices nothing', { timeout: 60_000 }, async t => {
  const spans: any[] = [], keys: string[] = []
  const collector = createServer((q, s) => {
    let body = ''
    keys.push(...Object.keys(q.headers).filter(name => name.startsWith('x-km')))
    q.on('data', d => body += d).on('end', () => { spans.push(...JSON.parse(body).resourceSpans.flatMap((r: any) => r.scopeSpans.flatMap((g: any) => g.spans))); s.end('{}') })
  }).listen(0)
  t.after(() => { collector.closeAllConnections(); collector.close() })

  const app = await boot(t, { traceSettleMs: 20 })
  const m = machine(t)
  mkdirSync(join(m.dir, '.pm2'))
  writeFileSync(join(m.dir, '.pm2/agent.json5'), JSON.stringify({ public_key: 'a', secret_key: 'b', machine_name: 'c', info_node: 'http://127.0.0.1:9' }))
  mkdirSync(join(m.dir, 'shop'))
  writeFileSync(join(m.dir, 'shop/.env'), `PM2_PUBLIC_KEY=pub\nPM2_SECRET_KEY=sec\nKEYMETRICS_NODE=${app.url}\n`)
  // As in a monorepo: the app's own package.json does not mention it.
  writeFileSync(join(m.dir, 'package.json'), JSON.stringify({ dependencies: { '@opentelemetry/sdk-node': '*' } }))
  writeFileSync(join(m.dir, 'shop/package.json'), '{}')
  writeFileSync(join(m.dir, 'shop/shop.cjs'), `const { NodeSDK } = require('@opentelemetry/sdk-node')
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http')
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http')
new NodeSDK({ traceExporter: new OTLPTraceExporter({ url: 'http://127.0.0.1:${(collector.address() as any).port}/v1/traces' }), instrumentations: [new HttpInstrumentation()] }).start()
const http = require('node:http')
const tracer = require('@opentelemetry/api').trace.getTracer('shop')
${server.replace("s.end('ok')", "tracer.startActiveSpan('think', span => { span.end(); s.writeHead(500).end('no') })")}`)
  m.pm2('start', 'shop.cjs', '--cwd', join(m.dir, 'shop'), '--node-args', '--import procpulse-agent', '-e', join(m.dir, 'err.log'))

  const { services } = await within(30, () => app.read('/api/operations'), o => o.services?.length)
  assert.ok(JSON.stringify(services).includes('shop'))
  // Long enough for the app to have traced what was sent to Procpulse, had it seen that.
  await within(20, () => spans.length, n => n > 30)
  assert.deepEqual([...new Set(spans.map(s => s.kind + s.name))].sort(), ['1think', '2GET', '3GET'])
  assert.deepEqual(keys, [])

  // A failed request is always kept. It has the id the app's own collector knows it by, and the step the app traced itself.
  const [kept] = await within(20, () => app.read('/api/traces?show=failed'), l => l.length)
  assert.ok(spans.some(s => s.traceId === kept.id))
  assert.ok((await app.read('/api/trace?id=' + kept.id)).spans.some((s: any) => s.name === 'think'))

  // A PM2 linked elsewhere stays linked.
  assert.match(m.logs(), /already reports to/)
  assert.ok(!m.list().some(p => p.name === 'procpulse-helper'))
  assert.equal((await app.read('/api/servers')).length, 0)
})
