import { ApiError } from '../modules/errors/ApiError.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const LENGTHS: Record<string, number> = { '1h': HOUR, '6h': 6 * HOUR, '24h': DAY, '7d': 7 * DAY, '14d': 14 * DAY, '30d': 30 * DAY }

/** A stretch of time, in milliseconds since 1970. */
export type Span = { from: number; to: number }

export function last(length: number): Span {
  const to = Date.now()
  return { from: Math.round(to - length), to }
}

/** What an address asks for: range=7d, or from and to. */
export function spanOf(query: URLSearchParams, fallback: string): Span {
  if (!query.has('from') && !query.has('to')) {
    const range = query.get('range') ?? ''
    return last(LENGTHS[Object.hasOwn(LENGTHS, range) ? range : fallback])
  }
  const from = Number(query.get('from') ?? NaN)
  const to = Math.min(Number(query.get('to') ?? NaN), Date.now())
  if (!(to - from >= MINUTE && to - from <= 366 * DAY)) throw new ApiError(400, 'choose a start and an end, at least a minute and at most a year apart')
  return { from: Math.round(from), to: Math.round(to) }
}
