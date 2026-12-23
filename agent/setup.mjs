// Runs once beside an app, started by index.mjs: links PM2 to Procpulse and keeps one helper running.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const HELPER = 'procpulse-helper'
const { pm2: folder, url, publicKey, secretKey, name } = JSON.parse(readFileSync(0, 'utf8'))
const { version } = JSON.parse(readFileSync(join(import.meta.dirname, 'package.json'), 'utf8'))
const home = process.env.PM2_HOME
const bin = join(folder, 'bin/pm2')
const say = message => console.error(`[procpulse] ${message}`)

// Every instance of every app gets here; one is enough.
const lock = join(home, 'procpulse-agent.lock')
try { if (Date.now() - statSync(lock).mtimeMs > 60_000) rmSync(lock, { recursive: true }) } catch {}
try { mkdirSync(lock) } catch { process.exit() }
process.on('exit', () => rmSync(lock, { recursive: true, force: true }))

/** Whether PM2 now reports to this Procpulse, and whether that was changed here. */
function link() {
  let saved
  try { saved = JSON.parse(readFileSync(join(home, 'agent.json5'), 'utf8')) } catch {}
  if (saved?.secret_key && saved.info_node?.replace(/\/+$/, '') !== url) {
    say(`PM2 already reports to ${saved.info_node}. Run pm2 unlink, then restart this app, to use ${url} instead.`)
    return { isLinked: false }
  }
  if (saved?.secret_key === secretKey && saved.public_key === publicKey && (!name || saved.machine_name === name)) return { isLinked: true }
  // PM2 prints the secret key, so its output is not passed on.
  execFileSync(process.execPath, [bin, 'link', secretKey, publicKey, name || hostname(), '--info-node', url], { stdio: 'ignore', timeout: 30_000 })
  return { isLinked: true, isNew: true }
}

try {
  const { isLinked, isNew } = link()
  if (isLinked) {
    const pm2 = createRequire(import.meta.url)(folder)
    const call = method => promisify(pm2[method].bind(pm2))
    await call('connect')()
    const found = (await call('list')()).filter(p => p.name === HELPER)
    if (isNew || found[0]?.pm2_env.status !== 'online' || found[0].pm2_env.PROCPULSE_AGENT !== version) {
      if (found.length) await call('delete')(HELPER)
      // As a module it does not keep a pm2-runtime container alive after the app itself has died.
      await call('start')({ name: HELPER, script: join(import.meta.dirname, 'helper.mjs'), env: { PM2_BIN: bin, PROCPULSE_AGENT: version } }, { started_as_module: true })
      say('connected PM2 and started the helper')
    }
    pm2.disconnect()
  }
} catch (error) {
  say(`could not set up PM2: ${error?.message ?? error}`)
}
process.exit()
