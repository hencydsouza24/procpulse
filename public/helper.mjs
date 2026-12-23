#!/usr/bin/env node
// Procpulse helper: run it under PM2 on a monitored server to stop and delete processes from the
// dashboard and to report CPU, memory and disk. No dependencies. Needs Node 22 or newer.
//
//   pm2 start helper.mjs --name procpulse-helper
//
// It reads the address, keys and server name that `pm2 link` saved. It only connects outward, and
// only ever runs `pm2 stop <id>` or `pm2 delete <id>`.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { homedir, cpus, totalmem, freemem } from 'node:os'
import { join } from 'node:path'

const home = process.env.PM2_HOME || join(homedir(), '.pm2')
const link = JSON.parse(readFileSync(join(home, 'agent.json5'), 'utf8'))
const url = link.info_node.replace(/^http/, 'ws').replace(/\/$/, '') + '/agent'
const headers = {
  'x-km-public': link.public_key,
  'x-km-secret': link.secret_key,
  'x-km-server': link.machine_name,
  'x-procpulse-role': 'helper',
}

const pm2 = args => new Promise((resolve, reject) =>
  execFile(process.env.PM2_BIN || 'pm2', args, { maxBuffer: 20e6 }, (error, stdout) => (error ? reject(error) : resolve(stdout))))

async function run({ action, processId, processName }) {
  if (!['stop', 'delete'].includes(action) || !Number.isInteger(processId)) throw new Error('not allowed')
  if (String(processId) === process.env.pm_id) throw new Error('the helper will not stop or delete itself')
  const list = await pm2(['jlist'])
  // Ids are reused after a delete, so the name must still match.
  const target = JSON.parse(list.slice(list.indexOf('['))).find(p => p.pm_id === processId)
  if (target?.name !== processName) throw new Error('that process is no longer there')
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
    host().then(send)
    timer = setInterval(() => host().then(send).catch(() => {}), 10_000)
  }
  socket.onmessage = async ({ data }) => {
    let command
    try {
      command = JSON.parse(data)
      await run(command)
      send({ type: 'result', id: command.id, ok: true })
    } catch (error) {
      send({ type: 'result', id: command?.id, ok: false, message: error.message })
    }
  }
  socket.onerror = () => {}
  socket.onclose = () => {
    clearInterval(timer)
    setTimeout(connect, 5000)
  }
}
connect()
