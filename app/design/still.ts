export type Place = { x: number; y: number; w: number; h: number };
export type Scroll = { x: number; y: number };
export type Seen = Place & { words: string; since: number; anchor: Place };

export const STILL_MS = 500;
export const SCROLL_MS = 350;
const SLACK = 4;

const near = (a: Place, b: Place) => [a.x - b.x, a.y - b.y, a.w - b.w, a.h - b.h].every(off => Math.abs(off) <= SLACK);

const inContent = (place: Place, scroll: Scroll): Place => ({ x: place.x + scroll.x, y: place.y + scroll.y, w: place.w, h: place.h });

function kept(before: Seen, place: Place, scroll: Scroll): Seen | undefined {
  if (!near(before, place)) return near(before.anchor, inContent(place, scroll)) ? { ...before, ...place } : undefined;
  const here = inContent(before, scroll);
  return near(before.anchor, here) ? before : { ...before, anchor: here };
}

export function see(before: Seen | undefined, place: Place | undefined, words: string, now: number, scroll: Scroll = { x: 0, y: 0 }): Seen | undefined {
  if (!place) return undefined;
  const same = before && before.words === words ? kept(before, place, scroll) : undefined;
  return same ?? { ...place, words, since: now, anchor: inContent(place, scroll) };
}

export const seenAs = (id: string, label: string, ...shown: readonly string[]) => JSON.stringify([id, label, ...shown]);

export const pressed = (seen: Seen | undefined, touchedAt: number, scrolledAt = -Infinity) => (seen && touchedAt - seen.since >= STILL_MS && touchedAt - scrolledAt >= SCROLL_MS ? seen : undefined);

export const released = (down: Seen | undefined, place: Place | undefined, words: string) => down !== undefined && place !== undefined && down.words === words && near(down, place);

type Key = { card: object | null; repeat: boolean };

export const keyed = (key: Key | undefined, focused: object | null, card: object | null) => (key ? !key.repeat && key.card === card : !focused || focused === card);
