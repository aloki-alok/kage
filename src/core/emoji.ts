import { EMOJI } from './emoji-data.ts';

const TONABLE = '~';
const TABLE = new Map(EMOJI.split(';').flatMap(entry => {
  const [glyph = '', ...names] = entry.split(' ');
  return names.map(name => [name, glyph] as const);
}));
const RUN = /(?<!:)(?::[a-z0-9_+-]+:)+(?!:)/g;
const NAME = /:([a-z0-9_+-]+):/g;
const TONE = /^skin-tone-[2-6]$/;
const WORD = /[A-Za-z0-9]/;

export const KEPT = /```[\s\S]*?(?:```|$)|`[^`\n]*`?|(?:https?:\/\/|mailto:)[^\s<>|`]+|\]\([^)\n]*\)/g;

function toned(glyph: string, tone: string): string {
  const [first = '', ...rest] = glyph;
  return [first, tone, ...(rest[0] === '\uFE0F' ? rest.slice(1) : rest)].join('');
}

function shown(run: string): string {
  const names = [...run.matchAll(NAME)].map(m => m[1] ?? '');
  let out = '';
  for (let i = 0; i < names.length; i++) {
    const name = names[i] ?? '', glyph = TABLE.get(name), next = names[i + 1] ?? '';
    if (glyph === undefined) out += `:${name}:`;
    else if (!glyph.endsWith(TONABLE)) out += glyph;
    else if (TONE.test(next)) { out += toned(glyph.slice(0, -1), TABLE.get(next) ?? ''); i++; }
    else out += glyph.slice(0, -1);
  }
  return out;
}

const replaced = (text: string) => text.replace(RUN, (run: string, at: number) =>
  WORD.test(text[at - 1] ?? '') && WORD.test(text[at + run.length] ?? '') ? run : shown(run));

export function emojify(text: string): string {
  if (!text.includes(':')) return text;
  let out = '', at = 0;
  for (const kept of text.matchAll(KEPT)) {
    out += replaced(text.slice(at, kept.index)) + kept[0];
    at = kept.index + kept[0].length;
  }
  return out + replaced(text.slice(at));
}

export const clip = (text: string, most: number) => text.slice(0, most).replace(/[\uD800-\uDBFF]$/, '');
