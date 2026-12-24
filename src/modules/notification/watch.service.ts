// A watch is a saved alert rule or uptime check: both are stored, edited, paused and tested the same way.
import type { Db } from '../db/db.service.ts'
import { ApiError } from '../errors/ApiError.ts'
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
  describe?(id: number): Promise<object>
  beforeSave?(): void
  changed?(id: number): void
  removed?(id: number): Promise<unknown>
}

export async function createWatches<T extends { id: number }>(db: Db, notifier: Notifier, kind: Kind) {
  const { table, lists } = kind
  const columns = [...SHARED, ...kind.columns]
  const find = (id: number) => db.get(`SELECT * FROM ${table} WHERE id = ?`, id)
  // Kept in memory, because they are looked at several times a second.
  let active: T[] = []
  const load = async () => { active = await db.all<T>(`SELECT * FROM ${table} WHERE paused = 0`) }
  await load()
  const parsed = (row: any) => Object.fromEntries(lists.map(c => [c, JSON.parse(row[c])]))
  const changed = async (id: number) => {
    await load()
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
    /** Those that are not paused. */
    active: () => active,
    list: async () => Promise.all((await db.all(`SELECT id, webhook != '' AS hasWebhook, pagerduty != '' AS hasPagerduty, ${columns.filter(c => !SECRET.includes(c))} FROM ${table} ORDER BY id`))
      .map(async r => ({ ...r, hasWebhook: Boolean(r.hasWebhook), hasPagerduty: Boolean(r.hasPagerduty), paused: Boolean(r.paused), ...parsed(r), ...await kind.describe?.(r.id) }))),

    /** Adds one, or changes the one whose id is given. */
    async save(input: any) {
      const old = input?.id === undefined ? undefined : await find(Number(input.id))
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
      if (!old) {
        const added = await db.get<{ id: number }>(`INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')}) RETURNING id`, ...values)
        await changed(added!.id)
        return { id: added!.id }
      }
      await db.run(`UPDATE ${table} SET ${columns.map(c => `${c} = ?`)} WHERE id = ?`, ...values, old.id)
      await changed(old.id)
      return { id: old.id as number }
    },
    async remove(id: number) {
      await db.run(`DELETE FROM ${table} WHERE id = ?`, id)
      await changed(id)
      await kind.removed?.(id)
    },
    async pause(id: number, paused: boolean) {
      await db.run(`UPDATE ${table} SET paused = ? WHERE id = ?`, Number(paused), id)
      await changed(id)
    },
    async test(id: number) {
      const row = await find(id) as (Channel & { name: string }) | undefined
      if (!row) throw new ApiError(404, 'it no longer exists')
      if (!row.webhook && !row.email && !row.pagerduty) throw new ApiError(400, 'it sends no messages')
      const problems = await notifier.deliver(row, `Test from Procpulse: "${row.name}" can reach you.`)
      return problems.length ? { ok: false, message: problems.join('; ') } : { ok: true }
    },
  }
}
export type Watches = Awaited<ReturnType<typeof createWatches>>
