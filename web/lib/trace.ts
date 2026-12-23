import type {TraceStep} from '../api/types.ts';

const TRACE_ID = /"?trace_?id"?\s*[:=]\s*"?([0-9a-f]{32})\b/gi;
/** The IDs are for the menu, not for reading. */
export const withoutTraceIds = (line: string) =>
  line.replace(/,?"trace_id":"[0-9a-f]{32}","span_id":"[0-9a-f]{16}","trace_flags":"\d+"/g, '').replace(/ trace_id=[0-9a-f]{32}$/i, '').replace(/\{,/g, '{').replace(/ \{\}$/, '');
const MAX_IDS = 50;
/** The latest distinct trace IDs that loggers with OpenTelemetry add to their lines. */
export const traceIds = (lines: string[]) =>
  [...new Set(lines.flatMap(l => [...l.matchAll(TRACE_ID)].map(m => m[1].toLowerCase())).reverse())].slice(0, MAX_IDS);

/** Steps in the order they ran, each one below the step that started it. */
export function arrange(spans: TraceStep[]) {
  const ids = new Set(spans.map(s => s.id));
  const children = new Map<string, TraceStep[]>();
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    // A step whose parent was not recorded starts at the left edge.
    const parent = ids.has(s.parentId) && s.parentId !== s.id ? s.parentId : '';
    children.set(parent, [...(children.get(parent) ?? []), s]);
  }
  const rows: (TraceStep & {depth: number})[] = [];
  const place = (parent: string, depth: number) => {
    for (const s of children.get(parent) ?? []) {
      rows.push({...s, depth});
      place(s.id, depth + 1);
    }
  };
  place('', 0);
  return rows;
}
