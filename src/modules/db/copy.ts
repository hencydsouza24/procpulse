// Moves everything from a SQLite file into an empty Postgres.
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { openDb, type Row } from './db.service.ts'
import { migrate, TABLES } from './schema.ts'
import { openSqlite } from './sqlite.ts'

const PAGE = 2000

/** Resolves to the number of rows copied. The file only gets the tables and columns of this version. */
export async function copyDatabase(path: string, databaseUrl: string) {
  if (!existsSync(path)) throw new Error(`there is no file ${path}`)
  const upgraded = openSqlite(path)
  await migrate(upgraded)
  await upgraded.close()

  const source = new DatabaseSync(path, { readOnly: true })
  const target = await openDb({ databaseUrl, dbPath: '' })
  try {
    for (const table of TABLES) {
      if (await target.get(`SELECT 1 AS found FROM ${table} LIMIT 1`)) throw new Error('the Postgres database already holds Procpulse data; to start over, run DROP SCHEMA procpulse CASCADE on it')
    }
    let copied = 0
    for (const table of TABLES) {
      const columns = source.prepare('SELECT name, type FROM pragma_table_info(?)').all(table) as { name: string; type: string }[]
      // SQLite keeps a fraction in a whole-number column; Postgres refuses it.
      const whole = columns.filter(c => c.type === 'INTEGER').map(c => c.name)
      let count = 0
      for (const row of source.prepare(`SELECT * FROM ${table}`).iterate() as Iterable<Row>) {
        for (const c of whole) if (typeof row[c] === 'number') row[c] = Math.round(row[c])
        target.insert(table, { ...row })
        if (++count % PAGE === 0) await target.flush()
      }
      await target.flush()
      const stored = (await target.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n
      if (stored !== count) throw new Error(`only ${stored} of ${count} rows of ${table} arrived`)
      // New rows must count on from the copied ones.
      if (whole.includes('id')) await target.run(`SELECT setval(pg_get_serial_sequence('procpulse.${table}', 'id'), (SELECT MAX(id) FROM ${table}))`)
      copied += count
    }
    return copied
  } finally {
    source.close()
    await target.close()
  }
}
