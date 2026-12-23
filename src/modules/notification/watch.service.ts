// A watch is a saved alert rule or uptime check: both are stored, edited, paused and tested the same way.
import type { DatabaseSync } from 'node:sqlite'
import { ApiError } from '../errors/ApiError.ts'
import { addColumn } from '../store/addColumn.ts'
import type { Channel, Notifier } from './notification.service.ts'

const SHARED = ['name', 'webhook', 'email', 'headers', 'pagerduty', 'paused']
// Webhook addresses and headers are secrets, so they are never sent back.
const SECRET = ['webhook', 'headers', 'pagerduty']

export const isWebUrl = (value: unknown) => /^https?:\/\/./.test(String(value)) && URL.canParse(String(value))
export const atLeast = (value: unknown, min: number) => typeof value === 'number' && Number.isFinite(value) && value >= min

type Kind = {
  table: string
  /** Start of the keys this kind reports under. */
  key: string
  /** Columns besides the shared ones. */
  columns: string[]
  /** Columns that hold a JSON list of names. */
  lists: string[]
  defaults: Record<string, unknown>
  /** Tidies what was sent, in place. */
  clean(v: any): void
  /** What is wrong with it, if anything. */
  problem(v: any): string | undefined
  describe?(id: number): object
  beforeSave?(): void
  changed?(id: number): void
  removed?(id: number): void
}

/** The table must already exist. */
export function createWatches(db: DatabaseSync, notifier: Notifier, kind: Kind) {
  const { table, lists } = kind
  addColumn(db, table, 'email', "TEXT DEFAULT ''")
  addColumn(db, table, 'headers', "TEXT DEFAULT '{}'")
  addColumn(db, table, 'pagerduty', "TEXT DEFAULT ''")
  addColumn(db, table, 'paused', 'REAL DEFAULT 0')
  const columns = [...SHARED, ...kind.columns]
  const find = (id: number) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as any
  const parsed = (row: any) => Object.fromEntries(lists.map(c => [c, JSON.parse(row[c])]))
  const changed = (id: number) => {
    notifier.forget(`${kind.key} ${id}`)
    kind.changed?.(id)
  }

  const problem = (v: any) => {
    if (!v.name) return 'give it a name'
    if (v.webhook && !isWebUrl(v.webhook)) return 'the webhook must be an http(s) address'
    if (v.email && !/^[^\s@,<>]+@[^\s@,<>]+$/.test(v.email)) return 'give one email address'
    if (v.email && !notifier.hasEmail) return 'email is not set up on this Procpulse server, see PROCPULSE_SMTP_URL'
    if (!v.webhook && !v.email && !v.pagerduty && !v.action) return 'choose a webhook, an email address, PagerDuty or an action'
    try { new Headers(JSON.parse(v.headers)) } catch { return 'webhook headers need valid names and values' }
    return kind.problem(v)
  }

  return {
    list: () => (db.prepare(`SELECT id, webhook != '' AS hasWebhook, pagerduty != '' AS hasPagerduty, ${columns.filter(c => !SECRET.includes(c))} FROM ${table} ORDER BY id`).all() as any[])
      .map(r => ({ ...r, hasWebhook: Boolean(r.hasWebhook), hasPagerduty: Boolean(r.hasPagerduty), paused: Boolean(r.paused), ...parsed(r), ...kind.describe?.(r.id) })),

    /** Adds one, or changes the one whose id is given. */
    save(input: any) {
      const old = input?.id === undefined ? undefined : find(Number(input.id))
      if (input?.id !== undefined && !old) throw new ApiError(404, 'it no longer exists')
      // What an edit leaves out stays as it was, so secrets need not be typed again.
      const kept = old && { ...old, headers: JSON.parse(old.headers), ...parsed(old) }
      const v = { ...kind.defaults, ...kept, ...input, paused: old?.paused ?? 0 }
      for (const field of ['webhook', 'email', 'pagerduty', 'action']) v[field] = String(v[field] ?? '').trim()
      for (const field of lists) v[field] = JSON.stringify(Array.isArray(v[field]) ? v[field].slice(0, 100).map(String) : [])
      v.headers = JSON.stringify(v.headers ?? {})
      v.name = String(v.name ?? '').trim().slice(0, 60)
      kind.clean(v)
      const wrong = problem(v)
      if (wrong) throw new ApiError(400, wrong)
      kind.beforeSave?.()
      const values = columns.map(c => v[c])
      if (!old) return { id: Number(db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`).run(...values).lastInsertRowid) }
      db.prepare(`UPDATE ${table} SET ${columns.map(c => `${c} = ?`)} WHERE id = ?`).run(...values, old.id)
      changed(old.id)
      return { id: old.id as number }
    },
    remove(id: number) {
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id)
      changed(id)
      kind.removed?.(id)
    },
    pause(id: number, paused: boolean) {
      db.prepare(`UPDATE ${table} SET paused = ? WHERE id = ?`).run(Number(paused), id)
      changed(id)
    },
    async test(id: number) {
      const row = find(id) as (Channel & { name: string }) | undefined
      if (!row) throw new ApiError(404, 'it no longer exists')
      if (!row.webhook && !row.email && !row.pagerduty) throw new ApiError(400, 'it sends no messages')
      const problems = await notifier.deliver(row, `Test from Procpulse: "${row.name}" can reach you.`)
      return problems.length ? { ok: false, message: problems.join('; ') } : { ok: true }
    },
  }
}
export type Watches = ReturnType<typeof createWatches>
