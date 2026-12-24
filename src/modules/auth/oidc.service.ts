// Sign-in through an OpenID Connect provider: code flow with PKCE, roles from an email allowlist.
import * as client from 'openid-client'
import type { Role, User } from '../user/user.service.ts'

export type OidcOptions = { issuer: string; clientId: string; clientSecret: string; admins: string[]; viewers: string[] }

const FLOW_MS = 10 * 60 * 1000
const MAX_FLOWS = 1000

export function createOidc(opts: OidcOptions, redirectUri: string) {
  const flows = new Map<string, { verifier: string; state: string; nonce: string; expires: number }>()
  const lower = (list: string[]) => new Set(list.map(email => email.trim().toLowerCase()).filter(Boolean))
  const admins = lower(opts.admins)
  const viewers = lower(opts.viewers)
  const roleOf = (email: string): Role | undefined => (admins.has(email) ? 'admin' : viewers.has(email) ? 'viewer' : undefined)
  const issuer = new URL(opts.issuer)
  // Plain HTTP is only ever accepted for a provider on this machine.
  const local = issuer.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(issuer.hostname)

  // Discovered on first use, so Procpulse still starts while the provider is down.
  let config: Promise<client.Configuration> | undefined
  const discover = () => config ??= client
    .discovery(issuer, opts.clientId, opts.clientSecret, undefined, local ? { execute: [client.allowInsecureRequests] } : undefined)
    .catch(error => {
      config = undefined
      throw error
    })

  return {
    roleOf,
    /** Everyone the lists let in. On both lists means admin, as at sign-in. */
    people: (): User[] => [...new Set([...admins, ...viewers])].map(name => ({ name, role: roleOf(name)! })),

    async begin() {
      const flow = { verifier: client.randomPKCECodeVerifier(), state: client.randomState(), nonce: client.randomNonce(), expires: Date.now() + FLOW_MS }
      const url = client.buildAuthorizationUrl(await discover(), {
        redirect_uri: redirectUri,
        scope: 'openid profile email',
        state: flow.state,
        nonce: flow.nonce,
        code_challenge: await client.calculatePKCECodeChallenge(flow.verifier),
        code_challenge_method: 'S256',
      })
      const id = client.randomState()
      flows.set(id, flow)
      // Anyone can start a sign-in, so the unfinished ones are capped.
      if (flows.size > MAX_FLOWS) flows.delete(flows.keys().next().value!)
      return { id, url: url.href }
    },

    /** The signed-in user, or 'denied' when the provider vouched for an email that is on neither list. */
    async finish(id: string, query: string): Promise<User | 'denied'> {
      const flow = flows.get(id)
      flows.delete(id)
      if (!flow || flow.expires < Date.now()) throw new Error('sign-in expired or not started here')
      const provider = await discover()
      const tokens = await client.authorizationCodeGrant(provider, new URL(redirectUri + query), {
        pkceCodeVerifier: flow.verifier,
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        idTokenExpected: true,
      })
      const claims = tokens.claims()!
      const info = typeof claims.email === 'string' ? claims : await client.fetchUserInfo(provider, tokens.access_token, claims.sub)
      const email = typeof info.email === 'string' ? info.email.toLowerCase() : ''
      const role = roleOf(email)
      return email && info.email_verified !== false && role ? { name: email, role } : 'denied'
    },
  }
}
export type Oidc = ReturnType<typeof createOidc>
