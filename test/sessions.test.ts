import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start } from '../src/app.ts'
import { addUser } from '../src/modules/user/user.service.ts'
import { openDb } from '../src/modules/db/db.service.ts'
import { emptyDb } from './helpers.ts'

const OLD = 'correct horse battery'

test('a login survives a restart, and ends with a new password or its time', async t => {
  const { db, drop } = await emptyDb()
  t.after(drop)
  const run = async <T>(work: (url: string) => Promise<T>) => {
    const app = await start({ publicKey: 'pub', secretKey: 'sec', ...db, port: 0 })
    return work(`http://127.0.0.1:${app.port}`).finally(() => app.close())
  }
  const login = (url: string, password: string) => fetch(url + '/api/login', { method: 'POST', body: JSON.stringify({ name: 'root', password }) }).then(r => r.headers.get('set-cookie')?.split(';')[0] ?? '')
  const me = (url: string, cookie: string) => fetch(url + '/api/me', { headers: { cookie } }).then(r => r.status)

  await addUser(db, 'root', OLD, 'admin')
  const cookie = await run(url => login(url, OLD))
  assert.equal(await run(url => me(url, cookie)), 200)

  // What is stored cannot be used to sign in.
  const stored = await openDb(db)
  assert.ok(!JSON.stringify(await stored.all('SELECT * FROM sessions')).includes(cookie.split('=')[1]))
  await stored.close()

  // Reset from the command line, as someone who fears a stolen login would.
  await addUser(db, 'root', 'another long password', 'admin')
  const later = await run(async url => {
    assert.equal(await me(url, cookie), 401)
    return login(url, 'another long password')
  })
  const expire = await openDb(db)
  await expire.run('UPDATE sessions SET expires = ?', Date.now() - 1)
  await expire.close()
  assert.equal(await run(url => me(url, later)), 401)
})
