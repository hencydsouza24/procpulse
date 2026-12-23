#!/usr/bin/env node
// Procpulse helper: run it under PM2 on a monitored server to stop, delete and configure processes from
// the dashboard and to report CPU, memory and disk. No dependencies. Needs Node 22 or newer.
// Setup steps: node helper.mjs --help
//
// It reads the address, keys and server name that `pm2 link` saved. It only connects outward, and
// only ever runs `pm2 stop`, `pm2 delete`, `pm2 scale` and `pm2 restart` with the options listed below.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { homedir, cpus, totalmem, freemem } from 'node:os'
import { join } from 'node:path'

const home = process.env.PM2_HOME || join(homedir(), '.pm2')
const HELP = `Procpulse helper

1. Connect PM2 to Procpulse first, with the pm2 link command from its Servers page.
2. As the same user that runs PM2, start this file:
     pm2 start ${process.argv[1]} --name procpulse-helper
3. Check it: pm2 logs procpulse-helper
   It should say "connected to". The Servers page then shows the helper as connected.
4. To bring it back after a reboot (this saves your whole current PM2 list): pm2 save`
if (process.argv.includes('--help')) {
  console.log(HELP)
  process.exit(0)
}
const stop = problem => {
  console.error(`${problem}\n\n${HELP}`)
  process.exit(1)
}
if (typeof WebSocket === 'undefined') stop(`Node 22 or newer is needed, this is ${process.version}.`)

function readLink() {
  try {
    const saved = JSON.parse(readFileSync(join(home, 'agent.json5'), 'utf8'))
    if (saved.info_node && saved.public_key && saved.secret_key) return saved
  } catch {}
  stop(`PM2 is not linked to Procpulse: no connection details in ${home}. Run the pm2 link command first, as this same user.`)
}
const link = readLink()
const hash = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
const url = link.info_node.replace(/^http/, 'ws').replace(/\/$/, '') + '/agent'
const headers = {
  'x-km-public': link.public_key,
  'x-km-secret': link.secret_key,
  'x-km-server': link.machine_name,
  'x-procpulse-role': 'helper',
}

const pm2 = args => new Promise((resolve, reject) =>
  execFile(process.env.PM2_BIN || 'pm2', args, { maxBuffer: 20e6 }, (error, stdout) => (error ? reject(error) : resolve(stdout))))

const MB = 1024 * 1024
// PM2 reads a limit of 0 as always exceeded, so no limit is sent as one nothing reaches.
const NO_LIMIT = '1024G'
const NUMBERS = {
  memoryMb: ['--max-memory-restart', 0, 1_000_000],
  maxRestarts: ['--max-restarts', 1, 100_000],
  restartDelay: ['--restart-delay', 0, 3_600_000],
  backoff: ['--exp-backoff-restart-delay', 0, 3_600_000],
  killTimeout: ['--kill-timeout', 100, 600_000],
}
const CRON = /^[\d*][\w*\/,-]*( [\w*][\w*\/,-]*){4}$/

// Named fields only: the full PM2 entry holds the app's environment, secrets included.
function readSettings(app) {
  const { max_memory_restart: limit, max_restarts, restart_delay, exp_backoff_restart_delay, kill_timeout, cron_restart, exec_mode } = app[0].pm2_env
  return {
    memoryMb: limit > 0 && limit < 1024 ** 4 ? Math.round(limit / MB) : 0,
    maxRestarts: max_restarts ?? 16,
    restartDelay: restart_delay ?? 0,
    backoff: exp_backoff_restart_delay ?? 0,
    killTimeout: kill_timeout ?? 1600,
    cron: cron_restart && String(cron_restart) !== '0' ? String(cron_restart) : '',
    instances: app.length,
    cluster: exec_mode === 'cluster_mode',
  }
}

async function saveSettings(app, settings) {
  const { cron, instances, ...numbers } = settings ?? {}
  const args = []
  for (const [name, value] of Object.entries(numbers)) {
    const [flag, min, max] = Object.hasOwn(NUMBERS, name) ? NUMBERS[name] : []
    if (!flag) throw new Error(`unknown setting ${name}`)
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be a whole number from ${min} to ${max}`)
    if (name !== 'memoryMb') args.push(flag, String(value))
    else if (value === 0) args.push(flag, NO_LIMIT)
    else {
      const used = Math.ceil(Math.max(...app.map(p => p.monit?.memory ?? 0)) / MB)
      if (value <= used) throw new Error(`the app already uses ${used} MB, so that limit would restart it over and over`)
      args.push(flag, `${value}M`)
    }
  }
  if (cron !== undefined) {
    if (cron !== '' && !(typeof cron === 'string' && CRON.test(cron))) throw new Error('the schedule must be five cron fields, such as 0 3 * * *')
    args.push('--cron-restart', cron || '0')
  }
  if (instances !== undefined) {
    if (app[0].pm2_env.exec_mode !== 'cluster_mode') throw new Error('only cluster mode apps can have more instances')
    if (!Number.isInteger(instances) || instances < 1 || instances > 64) throw new Error('instances must be from 1 to 64')
    if (!/^[A-Za-z_][\w.-]*$/.test(app[0].name) || app[0].name === 'all') throw new Error('this app name cannot be scaled from here')
  }
  if (!args.length && instances === undefined) throw new Error('nothing to change')
  if (args.length) await pm2(['restart', ...app.map(p => String(p.pm_id)), ...args])
  if (instances !== undefined && instances !== app.length) await pm2(['scale', app[0].name, String(instances)])
}

async function run({ action, processId, processName, settings }) {
  if (!['stop', 'delete', 'settings', 'configure'].includes(action) || !Number.isInteger(processId)) throw new Error('not allowed')
  if (String(processId) === process.env.pm_id) throw new Error('the helper will not stop or delete itself')
  const list = await pm2(['jlist'])
  // Ids are reused after a delete, so the name must still match.
  const all = JSON.parse(list.slice(list.indexOf('[')))
  const target = all.find(p => p.pm_id === processId)
  if (target?.name !== processName) throw new Error('that process is no longer there')
  const app = all.filter(p => p.name === processName)
  if (action === 'settings') return readSettings(app)
  if (action === 'configure') return saveSettings(app, settings)
  await pm2([action, String(processId)])
}

const times = () => cpus().reduce((sum, { times: t }) => ({ idle: sum.idle + t.idle, all: sum.all + t.user + t.nice + t.sys + t.idle + t.irq }), { idle: 0, all: 0 })
let previous = times()

async function host() {
  const now = times()
  const cpu = 100 * (1 - (now.idle - previous.idle) / Math.max(now.all - previous.all, 1))
  previous = now
  const disk = await statfs('/')
  return {
    type: 'host',
    cpu: Math.round(cpu * 10) / 10,
    memoryTotal: totalmem(),
    memoryUsed: totalmem() - freemem(),
    diskTotal: disk.blocks * disk.bsize,
    diskUsed: (disk.blocks - disk.bavail) * disk.bsize,
  }
}

function connect() {
  const socket = new WebSocket(url, { headers })
  let timer
  const send = message => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message))
  socket.onopen = () => {
    console.log(`connected to ${url} as ${link.machine_name}`)
    send({ type: 'hello', hash })
    host().then(send)
    timer = setInterval(() => host().then(send).catch(() => {}), 10_000)
  }
  socket.onmessage = async ({ data }) => {
    let command
    try {
      command = JSON.parse(data)
      send({ type: 'result', id: command.id, ok: true, data: await run(command) })
    } catch (error) {
      send({ type: 'result', id: command?.id, ok: false, message: error.message })
    }
  }
  socket.onerror = () => {}
  socket.onclose = () => {
    if (timer) console.log('connection lost, trying again in 5 seconds')
    else console.log(`cannot connect to ${url}. Check that the address opens from this server and that the key was not revoked. Trying again in 5 seconds.`)
    clearInterval(timer)
    setTimeout(connect, 5000)
  }
}
connect()
