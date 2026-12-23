export type Choosable = { id: string; buttons?: boolean | undefined };
export type Opened = { id: string | undefined; picked: boolean; seen: readonly string[] };

const ARM_MS = 600;

export function nextOpen(prev: Opened | undefined, cards: readonly Choosable[], engaged: boolean): Opened {
  const seen = cards.map(c => c.id), before = prev ?? { id: undefined, picked: false, seen: [] };
  const arrived = engaged ? undefined : cards.find(c => c.buttons && !before.seen.includes(c.id))?.id;
  const kept = cards.find(c => c.id === before.id);
  if (kept) return arrived && !before.picked && !kept.buttons ? { id: arrived, picked: false, seen } : { ...before, seen };
  const question = cards.find(c => !c.buttons)?.id;
  return { id: before.id === undefined ? arrived ?? question : question, picked: false, seen };
}

export function focusAfter(active: 'lost' | 'here' | 'away', open: string | undefined, ids: readonly string[]): { card: string } | 'composer' | undefined {
  if (active === 'away') return undefined;
  const card = open ?? ids[0];
  return card === undefined ? 'composer' : { card };
}

export const tooSoon = (byPointer: boolean, movedAt: number, now: number) => byPointer && now - movedAt < ARM_MS;
