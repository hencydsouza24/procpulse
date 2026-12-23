import type { DatabaseSync } from 'node:sqlite'

/** Brings a table from an older version up to date. Does nothing when the column is there. */
export function addColumn(db: DatabaseSync, table: string, name: string, type: string) {
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
}
