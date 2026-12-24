export const ACCENTS = ['ember', 'honey', 'green', 'teal', 'blue', 'indigo', 'violet', 'pink'] as const;
export type Accent = (typeof ACCENTS)[number];
export const ACCENT_NAMES: Record<Accent, string> = { ember: 'Ember', honey: 'Honey', green: 'Green', teal: 'Teal', blue: 'Blue', indigo: 'Indigo', violet: 'Violet', pink: 'Pink' };

export const isAccent = (name: string | undefined): name is Accent => ACCENTS.some(a => a === name);

export function accentFor(id: string): Accent {
  let hash = 2166136261;
  for (const letter of id) hash = Math.imul(hash ^ letter.codePointAt(0)!, 16777619);
  return ACCENTS[((hash ^ (hash >>> 15)) >>> 0) % ACCENTS.length]!;
}
