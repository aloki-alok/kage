export const ACCENTS = ['ember', 'honey', 'green', 'teal', 'blue', 'indigo', 'violet', 'pink'] as const;
export type Accent = (typeof ACCENTS)[number];
