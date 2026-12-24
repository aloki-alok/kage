export type Held<T> = { item: T; leaving: boolean };

export function keepLeaving<T extends { id: string }>(before: readonly Held<T>[], now: readonly T[]): Held<T>[] {
  const here = new Set(now.map(item => item.id));
  const next: Held<T>[] = now.map(item => ({ item, leaving: false }));
  let at = 0;
  for (const held of before) {
    const found = next.findIndex(n => n.item.id === held.item.id);
    if (found >= 0) at = found + 1;
    else if (!here.has(held.item.id)) next.splice(at++, 0, { item: held.item, leaving: true });
  }
  return next;
}

export const gone = <T extends { id: string }>(held: readonly Held<T>[], id: string) => held.filter(h => !(h.leaving && h.item.id === id));
