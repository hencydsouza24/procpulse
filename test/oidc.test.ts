import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { start } from '../src/app.ts'
import type { DbOptions } from '../src/modules/db/db.service.ts'
import { emptyDb } from './helpers.ts'

// A stand-in identity provider: discovery, token and userinfo, which is all the code flow calls.
async function provider(t: any, email: string) {
  let nonce = ''
  const http = createServer((req, res) => {
    const issuer = `http://127.0.0.1:${(http.address() as any).port}`
    const send = (body: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (req.url === '/.well-known/openid-configuration') {
      return send({ issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', userinfo_endpoint: issuer + '/userinfo', jwks_uri: issuer + '/jwks' })
    }
    if (req.url === '/token') {
      const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
      const now = Math.floor(Date.now() / 1000)
      const idToken = `${part({ alg: 'RS256' })}.${part({ iss: issuer, aud: 'procpulse', sub: 'u1', nonce, iat: now, exp: now + 60 })}.c2ln`
      return send({ access_token: 'at', token_type: 'bearer', id_token: idToken })
    }
    if (req.url === '/userinfo') return send({ sub: 'u1', email, email_verified: true })
    res.writeHead(404).end()
  })
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
  t.after(() => http.close())
  return { issuer: `http://127.0.0.1:${(http.address() as any).port}`, setNonce: (value: string) => { nonce = value } }
}

async function boot(t: any, email: string, { idp = undefined as Awaited<ReturnType<typeof provider>> | undefined, admins = ['Boss@Example.com'], db = { dbPath: ':memory:' } as DbOptions } = {}) {
  idp ??= await provider(t, email)
  const app = await start({
    publicKey: 'pub', secretKey: 'sec', ...db, port: 0, publicUrl: 'http://procpulse.test',
    oidc: { issuer: idp.issuer, clientId: 'procpulse', clientSecret: 'shh', admins, viewers: ['intern@example.com'] },
  })
  let closed: Promise<void> | undefined
  const close = () => closed ??= app.close()
  t.after(close)
  return { url: `http://127.0.0.1:${app.port}`, idp, close }
}

const go = (url: string, cookie = '') => fetch(url, { redirect: 'manual', headers: { cookie } })

async function signIn(url: string, idp: { setNonce: (v: string) => void }, state?: string) {
  const first = await go(url + '/api/oidc/login')
  const to = new URL(first.headers.get('location')!)
  idp.setNonce(to.searchParams.get('nonce')!)
  const cookie = first.headers.get('set-cookie')!.split(';')[0]
  const back = await go(`${url}/api/oidc/callback?code=abc&state=${state ?? to.searchParams.get('state')}`, cookie)
  return { to, back, session: back.headers.getSetCookie().find(c => c.startsWith('session='))?.split(';')[0] }
}

test('an allowlisted email signs in through the provider with its role and no password', async t => {
  const { url, idp } = await boot(t, 'boss@example.com')
  assert.deepEqual(await (await go(url + '/api/auth')).json(), { sso: true, password: false })

  const { to, back, session } = await signIn(url, idp)
  assert.equal(to.searchParams.get('redirect_uri'), 'http://procpulse.test/api/oidc/callback')
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(back.status, 302)
  assert.deepEqual(await (await go(url + '/api/me', session)).json(), { name: 'boss@example.com', role: 'admin' })
})

test('single sign-on admins have the same rights, and appear beside local users', async t => {
  const { url, idp } = await boot(t, 'boss@example.com')
  const { session } = await signIn(url, idp)
  const post = (path: string, body: unknown) => fetch(url + path, { method: 'POST', headers: { cookie: session!, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await post('/api/keys', { label: 'web' })).status, 200)
  assert.equal((await post('/api/tokens', { name: 'bot', role: 'viewer' })).status, 200)
  assert.deepEqual(await (await go(url + '/api/users', session)).json(), [
    { name: 'boss@example.com', role: 'admin', source: 'sso' },
    { name: 'intern@example.com', role: 'viewer', source: 'sso' },
  ])
})

test('a session outlives a restart, but not being taken off the lists', async t => {
  const { db, drop } = await emptyDb()
  const first = await boot(t, 'boss@example.com', { db })
  const { session } = await signIn(first.url, first.idp)
  await first.close()

  const second = await boot(t, '', { db, idp: first.idp })
  assert.equal((await go(second.url + '/api/users', session)).status, 200)
  await second.close()

  const third = await boot(t, '', { db, idp: first.idp, admins: ['someone@example.com'] })
  assert.equal((await go(third.url + '/api/me', session)).status, 401)
  await third.close()
  await drop()
})

test('a viewer email gets the viewer role', async t => {
  const { url, idp } = await boot(t, 'intern@example.com')
  const { session } = await signIn(url, idp)
  assert.equal((await go(url + '/api/users', session)).status, 403)
})

test('an email on neither list gets no session', async t => {
  const { url, idp } = await boot(t, 'stranger@example.com')
  const { back, session } = await signIn(url, idp)
  assert.equal(back.status, 403)
  assert.equal(session, undefined)
})

test('a callback with the wrong state gets no session', async t => {
  const { url, idp } = await boot(t, 'boss@example.com')
  const { back, session } = await signIn(url, idp, 'forged')
  assert.equal(back.status, 401)
  assert.equal(session, undefined)
})
