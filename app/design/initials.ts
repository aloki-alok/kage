const letters = new Intl.Segmenter();
const firstOf = (word: string) => [...letters.segment(word)][0]?.segment ?? '';

export const initials = (name: string, most = 2) => name.trim().split(/\s+/).slice(0, most).map(firstOf).join('').toUpperCase();
