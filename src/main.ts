import { start } from './server.ts'
import { RELEASES_URL } from './updates.ts'

const { PROCPULSE_PUBLIC_KEY: publicKey, PROCPULSE_SECRET_KEY: secretKey, PROCPULSE_PUBLIC_URL: publicUrl, PROCPULSE_DB, HOST, PORT } = process.env
if (!publicKey || !secretKey) {
  console.error('Set PROCPULSE_PUBLIC_KEY and PROCPULSE_SECRET_KEY')
  process.exit(1)
}
const env = process.env
const list = (value = '') => value.split(',')
const oidc = env.PROCPULSE_OIDC_ISSUER
  ? {
      issuer: env.PROCPULSE_OIDC_ISSUER,
      clientId: env.PROCPULSE_OIDC_CLIENT_ID ?? '',
      clientSecret: env.PROCPULSE_OIDC_CLIENT_SECRET ?? '',
      admins: list(env.PROCPULSE_OIDC_ADMINS),
      viewers: list(env.PROCPULSE_OIDC_VIEWERS),
    }
  : undefined
if (oidc && (!oidc.clientId || !oidc.clientSecret || !publicUrl)) {
  console.error('OIDC needs PROCPULSE_OIDC_CLIENT_ID, PROCPULSE_OIDC_CLIENT_SECRET and PROCPULSE_PUBLIC_URL')
  process.exit(1)
}
const smtp = env.PROCPULSE_SMTP_URL ? { url: env.PROCPULSE_SMTP_URL, from: env.PROCPULSE_SMTP_FROM ?? '' } : undefined
if (smtp && !smtp.from) {
  console.error('Email needs PROCPULSE_SMTP_FROM, the sender address')
  process.exit(1)
}
const app = await start({ oidc, smtp, releasesUrl: env.PROCPULSE_UPDATE_CHECK === 'off' ? undefined : RELEASES_URL, retentionDays: Number(env.PROCPULSE_RETENTION_DAYS) || undefined, publicKey, secretKey, publicUrl, dbPath: PROCPULSE_DB || 'procpulse.db', host: HOST, port: Number(PORT || 4000) })
console.log(`Procpulse listening on ${HOST || '127.0.0.1'}:${app.port}`)
process.on('SIGTERM', () => app.close().then(() => process.exit(0)))
