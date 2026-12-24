import { DatabaseSync } from 'node:sqlite'
import type { Driver } from './db.service.ts'

const CONSTRAINT = 19
const MISMATCH = 20

export function openSqlite(path: string): Driver {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 5000')
  return {
    all: async (sql, args) => db.prepare(sql).all(...args),
    run: async (sql, args) => Number(db.prepare(sql).run(...args).changes),
    // Nothing else can run in between, because none of this waits.
    async transaction(statements) {
      db.exec('BEGIN')
      try {
        for (const { sql, args } of statements) db.prepare(sql).run(...args)
        db.exec('COMMIT')
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    },
    create: async tables => db.exec(tables),
    async addColumn(table, name, type) {
      if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
    },
    // SQLite takes a bare column from the row that holds MAX(at).
    newest: column => column,
    isBadData: error => error instanceof TypeError || [CONSTRAINT, MISMATCH].includes(((error as { errcode?: number }).errcode ?? 0) & 0xff),
    close: async () => db.close(),
  }
}
