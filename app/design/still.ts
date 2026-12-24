export type Place = { x: number; y: number; w: number; h: number };
export type Seen = Place & { words: string; since: number };

export const STILL_MS = 500;
const SLACK = 4;

const near = (a: Place, b: Place) => [a.x - b.x, a.y - b.y, a.w - b.w, a.h - b.h].every(off => Math.abs(off) <= SLACK);

export function see(before: Seen | undefined, place: Place | undefined, words: string, now: number): Seen | undefined {
  if (!place) return undefined;
  if (before && before.words === words && near(before, place)) return before;
  return { ...place, words, since: now };
}

export const seenAs = (id: string, label: string, ...shown: readonly string[]) => JSON.stringify([id, label, ...shown]);

export const pressed = (seen: Seen | undefined, touchedAt: number) => (seen && touchedAt - seen.since >= STILL_MS ? seen : undefined);

export const released = (down: Seen | undefined, place: Place | undefined, words: string) => down !== undefined && place !== undefined && down.words === words && near(down, place);

type Key = { card: object | null; repeat: boolean };

export const keyed = (key: Key | undefined, focused: object | null, card: object | null) => (key ? !key.repeat && key.card === card : !focused || focused === card);
