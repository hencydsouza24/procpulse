import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { addUser, type Role } from './modules/user/user.service.ts'

const [name, role] = process.argv.slice(2)
if (!name || !role) {
  console.error('Usage: npm run user -- <name> <admin|viewer>')
  process.exit(1)
}

function askHidden(question: string) {
  const muted = new Writable({ write: (_chunk, _encoding, done) => done() })
  const input = createInterface({ input: process.stdin, output: muted, terminal: true })
  // Printed only now that the terminal is in raw mode, so fast typing is never echoed.
  process.stderr.write(question)
  return new Promise<string>(resolve => input.question('', answer => {
    input.close()
    process.stderr.write('\n')
    resolve(answer)
  }))
}

const password = process.env.PROCPULSE_PASSWORD ?? await askHidden('Password (12+ characters): ')
try {
  await addUser({ databaseUrl: process.env.DATABASE_URL || undefined, dbPath: process.env.PROCPULSE_DB || 'procpulse.db' }, name, password, role as Role)
  console.log(`Saved ${role} ${name}`)
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
