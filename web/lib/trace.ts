import type {TraceStep} from '../api/types.ts';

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
