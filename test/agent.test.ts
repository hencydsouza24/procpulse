import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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

test('an app with its own OpenTelemetry keeps it, and a PM2 linked elsewhere stays linked', { timeout: 60_000 }, async t => {
  const app = await boot(t)
  const m = machine(t)
  mkdirSync(join(m.dir, '.pm2'))
  writeFileSync(join(m.dir, '.pm2/agent.json5'), JSON.stringify({ public_key: 'a', secret_key: 'b', machine_name: 'c', info_node: 'http://127.0.0.1:9' }))
  writeFileSync(join(m.dir, '.env'), `PM2_PUBLIC_KEY=pub\nPM2_SECRET_KEY=sec\nKEYMETRICS_NODE=${app.url}\n`)
  writeFileSync(join(m.dir, 'package.json'), JSON.stringify({ dependencies: { '@opentelemetry/sdk-node': '*' } }))
  writeFileSync(join(m.dir, 'shop.cjs'), "const http = require('node:http')\nconsole.log('provider ' + require('@opentelemetry/api').trace.getTracerProvider().getDelegate().constructor.name)\n" + server)
  m.pm2('start', 'shop.cjs', '--node-args', '--import procpulse-agent', '-e', join(m.dir, 'err.log'), '-o', join(m.dir, 'out.log'))

  await within(20, m.logs, l => l.includes('already reports to'))
  assert.match(m.logs(), /has its own tracing/)
  assert.match(readFileSync(join(m.dir, 'out.log'), 'utf8'), /provider NoopTracerProvider/)
  assert.ok(!m.list().some(p => p.name === 'procpulse-helper'))
  assert.equal((await app.read('/api/servers')).length, 0)
})
