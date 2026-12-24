export type Place = { x: number; y: number; w: number; h: number };
export type Scroll = { x: number; y: number };
export type Seen = Place & { words: string; since: number; scroll: Scroll; anchor: Place };

export const STILL_MS = 500;
export const OWN_MS = 150;
const SLACK = 4;

const near = (a: Place, b: Place) => [a.x - b.x, a.y - b.y, a.w - b.w, a.h - b.h].every(off => Math.abs(off) <= SLACK);

const inContent = (place: Place, scroll: Scroll): Place => ({ x: place.x + scroll.x, y: place.y + scroll.y, w: place.w, h: place.h });

function kept(before: Seen, place: Place, scroll: Scroll, own: boolean): Seen | undefined {
  if (near(before, place)) {
    if (before.scroll.x === scroll.x && before.scroll.y === scroll.y) return before;
    const here = inContent(before, scroll);
    return { ...before, scroll, anchor: near(before.anchor, here) ? before.anchor : here };
  }
  return own && near(before.anchor, inContent(place, scroll)) ? { ...before, ...place, scroll } : undefined;
}

export function see(before: Seen | undefined, place: Place | undefined, words: string, now: number, scroll: Scroll = { x: 0, y: 0 }, own = false): Seen | undefined {
  if (!place) return undefined;
  const same = before && before.words === words ? kept(before, place, scroll, own) : undefined;
  return same ?? { ...place, words, since: now, scroll, anchor: inContent(place, scroll) };
}

export const seenAs = (id: string, label: string, ...shown: readonly string[]) => JSON.stringify([id, label, ...shown]);

export const pressed = (seen: Seen | undefined, touchedAt: number, scrolledAt = -Infinity) => (seen && touchedAt - seen.since >= STILL_MS && touchedAt - scrolledAt >= OWN_MS ? seen : undefined);

export const released = (down: Seen | undefined, place: Place | undefined, words: string) => down !== undefined && place !== undefined && down.words === words && near(down, place);

type Key = { card: object | null; repeat: boolean };

export const keyed = (key: Key | undefined, focused: object | null, card: object | null) => (key ? !key.repeat && key.card === card : !focused || focused === card);
