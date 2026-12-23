export type Slot = {now: string; old?: string};

/** Which characters of a number changed; `old` is set on those that did. */
export function tick(before: string, now: string): {isUp: boolean; slots: Slot[]} {
  const isAligned = before.length === now.length;
  return {
    isUp: parseFloat(now.replace(/,/g, '')) >= parseFloat(before.replace(/,/g, '')),
    slots: [...now].map((char, i) => (isAligned && before[i] === char ? {now: char} : {now: char, old: isAligned ? before[i] : ''})),
  };
}
