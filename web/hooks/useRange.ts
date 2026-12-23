import {parseAsStringLiteral, useQueryState} from 'nuqs';

export const RANGES = ['1h', '24h', '7d', '30d'] as const;
export type Range = (typeof RANGES)[number];

/** The time range, kept in the address so a view can be shared. */
export const useRange = (initial: Range = '1h') => useQueryState('range', parseAsStringLiteral(RANGES).withDefault(initial));
