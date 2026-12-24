import { start } from './app.ts'
import { config } from './config/config.ts'

const app = await start(config).catch(error => {
  // Only the message: other fields can hold the database password.
  console.error(`Procpulse could not start: ${(error as Error).message}`)
  process.exit(1)
})
console.log(`Procpulse listening on ${config.host || '127.0.0.1'}:${app.port}`)
process.on('SIGTERM', () => app.close().then(() => process.exit(0)))
