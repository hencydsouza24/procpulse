import { copyDatabase } from './modules/db/copy.ts'

const path = process.argv[2]
const databaseUrl = process.env.DATABASE_URL
if (!path || !databaseUrl) {
  console.error('Usage: DATABASE_URL=postgres://... npm run copy -- <SQLite file>')
  process.exit(1)
}
try {
  console.log(`Copied ${await copyDatabase(path, databaseUrl)} rows`)
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
