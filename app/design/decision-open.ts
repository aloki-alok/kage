export type Choosable = { id: string; buttons?: boolean | undefined };
export type Opened = { id: string | undefined; picked: boolean; seen: readonly string[] };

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

const SHOWN = 3;

export function firstCards<T extends Choosable>(cards: readonly T[], before: readonly string[], all: boolean): { shown: readonly T[]; more: number } {
  if (all || cards.length <= SHOWN) return { shown: cards, more: 0 };
  const newest = cards.findLast(c => !c.buttons);
  const first = new Set(cards.filter(c => c.buttons || c === newest || before.includes(c.id)));
  for (const card of cards) if (first.size < SHOWN) first.add(card);
  return { shown: cards.filter(c => first.has(c)), more: cards.length - first.size };
}
