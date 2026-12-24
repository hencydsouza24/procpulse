// Everything read from the environment. Stops the program when something needed is missing.
import type { Options } from '../app.ts'
import { RELEASES_URL } from '../modules/update/update.service.ts'

const env = process.env
const list = (value = '') => value.split(',')
const stop = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const { PROCPULSE_PUBLIC_KEY: publicKey, PROCPULSE_SECRET_KEY: secretKey } = env
// Render tells a service its own address.
const publicUrl = env.PROCPULSE_PUBLIC_URL || env.RENDER_EXTERNAL_URL
if (!publicKey || !secretKey) throw stop('Set PROCPULSE_PUBLIC_KEY and PROCPULSE_SECRET_KEY')

const oidc = env.PROCPULSE_OIDC_ISSUER
  ? {
      issuer: env.PROCPULSE_OIDC_ISSUER,
      clientId: env.PROCPULSE_OIDC_CLIENT_ID ?? '',
      clientSecret: env.PROCPULSE_OIDC_CLIENT_SECRET ?? '',
      admins: list(env.PROCPULSE_OIDC_ADMINS),
      viewers: list(env.PROCPULSE_OIDC_VIEWERS),
    }
  : undefined
if (oidc && (!oidc.clientId || !oidc.clientSecret || !publicUrl)) stop('OIDC needs PROCPULSE_OIDC_CLIENT_ID, PROCPULSE_OIDC_CLIENT_SECRET and PROCPULSE_PUBLIC_URL')

const smtp = env.PROCPULSE_SMTP_URL ? { url: env.PROCPULSE_SMTP_URL, from: env.PROCPULSE_SMTP_FROM ?? '' } : undefined
if (smtp && !smtp.from) stop('Email needs PROCPULSE_SMTP_FROM, the sender address')

export const config: Options = {
  publicKey, secretKey, publicUrl, oidc, smtp,
  adminPassword: env.PROCPULSE_ADMIN_PASSWORD || undefined,
  releasesUrl: env.PROCPULSE_UPDATE_CHECK === 'off' ? undefined : RELEASES_URL,
  retentionDays: Number(env.PROCPULSE_RETENTION_DAYS) || undefined,
  databaseUrl: env.DATABASE_URL || undefined,
  dbPath: env.PROCPULSE_DB || 'procpulse.db',
  host: env.HOST,
  port: Number(env.PORT || 4000),
}
