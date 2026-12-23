const HOUR = 3_600_000
const DAY = 24 * HOUR

export const RANGES: Record<string, number> = { '1h': HOUR, '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY }
