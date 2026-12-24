// One way to talk to the database, whichever it is. Queries are written once and must work in SQLite and in Postgres.
import { openPostgres } from './postgres.ts'
import { migrate } from './schema.ts'
import { openSqlite } from './sqlite.ts'

export type Value = string | number | null | Uint8Array
export type Row = Record<string, Value>
export type Statement = { sql: string; args: Value[] }
export type Driver = {
  all(sql: string, args: Value[]): Promise<any[]>
  /** Resolves to the number of rows it changed. */
  run(sql: string, args: Value[]): Promise<number>
  /** All of them or none. */
  transaction(statements: Statement[]): Promise<void>
  /** Creates the tables; types are written the SQLite way. */
  create(tables: string): Promise<void>
  /** Does nothing when the column is there. */
  addColumn(table: string, name: string, type: string): Promise<void>
  /** SQL for a column as it was in the newest row of a group. The query must select MAX(at) too. */
  newest(column: string): string
  /** What was sent is wrong, so trying again cannot help. */
  isBadData(error: unknown): boolean
  close(): Promise<void>
}
/** A Postgres address, or else the path of a SQLite file. */
export type DbOptions = { databaseUrl?: string; dbPath: string }

type Write = { mode: 'insert' | 'add' | 'replace'; table: string; key: string[]; row: Row }

const FLUSH_MS = 500
const RETRY_MS = 2000
const BATCH = 5000
/** What is kept while the database does not answer. */
const MAX_WAITING = 100_000
/** SQLite allows 32,766 values in one statement. */
const MAX_VALUES = 30_000

/** As few statements as possible, because each one is a trip to the database. */
function statements(writes: Write[]): Statement[] {
  const groups = new Map<string, { write: Write; rows: Map<string, Row> }>()
  for (const write of writes) {
    const { mode, table, key, row } = write
    const id = [mode, table, ...Object.keys(row)].join(' ')
    const group = groups.get(id) ?? { write, rows: new Map<string, Row>() }
    groups.set(id, group)
    const rowId = mode === 'insert' ? String(group.rows.size) : JSON.stringify(key.map(k => row[k]))
    const before = group.rows.get(rowId)
    group.rows.set(rowId, mode === 'add' && before
      ? Object.fromEntries(Object.entries(row).map(([c, v]) => [c, key.includes(c) ? v : Number(before[c]) + Number(v)]))
      : row)
  }
  return [...groups.values()].flatMap(({ write: { mode, table, key, row }, rows }) => {
    const columns = Object.keys(row)
    const changes = columns.filter(c => !key.includes(c)).map(c => (mode === 'add' ? `${c} = ${table}.${c} + excluded.${c}` : `${c} = excluded.${c}`))
    const end = mode === 'insert' ? '' : ` ON CONFLICT (${key}) DO UPDATE SET ${changes}`
    const all = [...rows.values()]
    const size = Math.floor(MAX_VALUES / columns.length)
    return Array.from({ length: Math.ceil(all.length / size) }, (_, i) => {
      const part = all.slice(i * size, (i + 1) * size)
      return {
        sql: `INSERT INTO ${table} (${columns}) VALUES ${part.map(() => `(${columns.map(() => '?')})`)}${end}`,
        args: part.flatMap(r => columns.map(c => r[c])),
      }
    })
  })
}

export async function openDb({ databaseUrl, dbPath }: DbOptions) {
  const driver = databaseUrl ? await openPostgres(databaseUrl) : openSqlite(dbPath)
  await migrate(driver).catch(async error => {
    await driver.close()
    throw error
  })

  let waiting: Write[] = []
  let flushing: Promise<void> | undefined
  let retryAt = 0
  let dropped = 0

  const save = async (writes: Write[]): Promise<void> => {
    try {
      await driver.transaction(statements(writes))
    } catch (error) {
      if (!driver.isBadData(error)) throw error
      if (writes.length === 1) return console.error(`could not store a row in ${writes[0].table}: ${(error as Error).message}`)
      // One bad row must not take the others with it.
      await save(writes.slice(0, writes.length >> 1))
      await save(writes.slice(writes.length >> 1))
    }
  }
  const dropOldest = () => { dropped += waiting.splice(0, waiting.length - MAX_WAITING).length }
  const saveAll = async () => {
    while (waiting.length) {
      const writes = waiting.splice(0, BATCH)
      try {
        await save(writes)
        if (retryAt) console.warn(`the database answers again${dropped ? `; ${dropped} rows were dropped while it was away` : ''}`)
        retryAt = dropped = 0
      } catch (error) {
        if (!retryAt) console.error(`the database does not accept data, keeping it in memory: ${(error as Error).message}`)
        retryAt = Date.now() + RETRY_MS
        // shortcut: if Postgres stored the batch and only its answer was lost, it is stored twice; number the batches when that matters.
        waiting = [...writes, ...waiting]
        dropOldest()
        return
      }
    }
  }
  /** Stores what is waiting. Reads that must include the latest data call it first. */
  const flush = async (force = false) => {
    if (flushing) await flushing
    if (!waiting.length || (!force && Date.now() < retryAt)) return
    await (flushing ??= saveAll().finally(() => { flushing = undefined }))
  }
  const queue = (write: Write) => {
    waiting.push(write)
    if (waiting.length > MAX_WAITING) dropOldest()
    if (waiting.length === BATCH) void flush()
  }
  const timer = setInterval(flush, FLUSH_MS)

  return {
    all: <T = any>(sql: string, ...args: Value[]) => driver.all(sql, args) as Promise<T[]>,
    get: async <T = any>(sql: string, ...args: Value[]) => (await driver.all(sql, args))[0] as T | undefined,
    /** What was queued before goes first, so a delete also reaches rows that were still waiting. */
    async run(sql: string, ...args: Value[]) {
      await flush()
      return driver.run(sql, args)
    },
    newest: driver.newest,
    flush: () => flush(),

    // These three return at once and are stored within half a second, many at a time.
    insert: (table: string, row: Row) => queue({ mode: 'insert', table, key: [], row }),
    /** Adds the numbers to the row with this key. */
    add: (table: string, key: Row, numbers: Record<string, number>) => queue({ mode: 'add', table, key: Object.keys(key), row: { ...key, ...numbers } }),
    /** Takes the place of the row with this key. */
    replace: (table: string, key: Row, values: Row) => queue({ mode: 'replace', table, key: Object.keys(key), row: { ...key, ...values } }),

    async close() {
      clearInterval(timer)
      await flush(true)
      if (waiting.length) console.error(`${waiting.length} rows were not stored`)
      await driver.close()
    },
  }
}
export type Db = Awaited<ReturnType<typeof openDb>>
