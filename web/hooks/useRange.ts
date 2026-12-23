import {parseAsInteger, parseAsStringLiteral, useQueryStates} from 'nuqs';

export const RANGES = ['1h', '6h', '24h', '7d', '14d', '30d'] as const;
type Preset = (typeof RANGES)[number];
/** Sent to the server as it is: a length that ends now, or two moments. */
export type Range = {range: Preset} | {from: number; to: number};

/** The time range, kept in the address so a view can be shared. */
export function useRange(): [Range, (range: Range) => void] {
  const [{range, from, to}, set] = useQueryStates({range: parseAsStringLiteral(RANGES).withDefault('1h'), from: parseAsInteger, to: parseAsInteger});
  return [from !== null && to !== null ? {from, to} : {range}, next => void set({range: null, from: null, to: null, ...next})];
}
