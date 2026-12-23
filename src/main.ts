import { start } from './server.ts'

const { PROCPULSE_PUBLIC_KEY: publicKey, PROCPULSE_SECRET_KEY: secretKey, PROCPULSE_PUBLIC_URL: publicUrl, PORT } = process.env
if (!publicKey || !secretKey) {
  console.error('Set PROCPULSE_PUBLIC_KEY and PROCPULSE_SECRET_KEY')
  process.exit(1)
}
const app = await start({ publicKey, secretKey, publicUrl, port: Number(PORT || 4000) })
console.log(`Procpulse on http://127.0.0.1:${app.port}`)
