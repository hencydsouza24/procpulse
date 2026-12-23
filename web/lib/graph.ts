type Place = {column: number; row: number};

/** Callers left; everything stands one step right of its furthest caller. */
export function arrangeMap(nodes: {id: string}[], edges: {from: string; to: string}[]) {
  const callersOf = (id: string) => edges.filter(e => e.to === id).map(e => e.from);
  const columnOf = new Map<string, number>();
  const place = (id: string, above: string[] = []): number => {
    const known = columnOf.get(id);
    if (known !== undefined) return known;
    // Apps can call each other in a circle: a caller already on the way here does not count.
    const callers = callersOf(id).filter(c => c !== id && !above.includes(c));
    const column = Math.max(-1, ...callers.map(c => place(c, [...above, id]))) + 1;
    columnOf.set(id, column);
    return column;
  };
  const columns = Math.max(-1, ...nodes.map(n => place(n.id))) + 1;

  const places = new Map<string, Place>();
  let rows = 0;
  for (let column = 0; column < columns; column++) {
    // In the order of their callers, so lines cross less.
    const height = (id: string) => {
      const above = callersOf(id).flatMap(c => places.get(c)?.row ?? []);
      return above.length ? above.reduce((a, b) => a + b, 0) / above.length : 0;
    };
    const ids = nodes.map(n => n.id).filter(id => columnOf.get(id) === column);
    ids.map(id => ({id, height: height(id)})).sort((a, b) => a.height - b.height).forEach(({id}, row) => places.set(id, {column, row}));
    rows = Math.max(rows, ids.length);
  }
  return {places, rows, columns};
}
