import { start } from './app.ts'
import { config } from './config/config.ts'

const app = await start(config)
console.log(`Procpulse listening on ${config.host || '127.0.0.1'}:${app.port}`)
process.on('SIGTERM', () => app.close().then(() => process.exit(0)))
