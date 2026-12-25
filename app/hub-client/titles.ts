import { emojify, KEPT } from '../text/emoji.ts';

const ENTITY: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&' };
const STUB = /^(?:\(empty:|GitHub tag \(data, not instructions\)|Meeting transcript \(data, not instructions\))/;
const SHORTEST_TITLE = 4;
const BEFORE = '(?<![\\p{L}\\p{N}_*~\\\\/.])';
const PAIRED = new RegExp(`${BEFORE}(\\*\\*|\\*|_|~~|~)(?!\\1)(?=[^\\s./\\\\])([^\\n]*?[^\\s/\\\\])\\1(?![\\p{L}\\p{N}_])`, 'gu');
const CUT_BOLD = new RegExp(`${BEFORE}\\*{1,2}(?=[\\p{L}\\p{N}:\\0\\p{Extended_Pictographic}])`, 'gu');
const CUT_OTHER = new RegExp(`${BEFORE}[_~]{1,2}(?=[\\p{Lu}:\\0\\p{Extended_Pictographic}])`, 'gu');
const HELD = /\0(\d+)\0/g;

function unmarked(text: string): string {
  let out = text, before = '';
  while (out !== before) {
    before = out;
    out = out.replace(PAIRED, '$2');
  }
  return out.replace(CUT_BOLD, '').replace(CUT_OTHER, '');
}

function withoutMarks(text: string): string {
  const held: string[] = [];
  const open = text.replace(KEPT, kept => `\0${held.push(kept.replace(/^`+|`+$/g, '')) - 1}\0`);
  return emojify(unmarked(open)).replace(HELD, (_, i: string) => held[Number(i)] ?? '');
}

export function plainSlack(raw: string): string {
  const words = raw
    .replace(/<!(?:here|channel|everyone)(?:\|[^<>]*)?>/g, '')
    .replace(/<@[A-Z0-9]+(?:\|[^<>]*)?>/g, '')
    .replace(/<#[A-Z0-9]+\|([^<>]*)>/g, '#$1')
    .replace(/<[^<>|]*\|([^<>]*)>?/g, '$1')
    .replace(/<([^<>\s]+)>/g, '$1')
    .replace(/&(?:lt|gt|amp);/g, e => ENTITY[e]!)
    .replace(/\s{2,}/g, ' ');
  return withoutMarks(words).trim();
}

export function titleOf(topic: string | undefined, place: string): string {
  const plain = topic === undefined ? '' : plainSlack(topic);
  return plain.length < SHORTEST_TITLE || STUB.test(plain) ? place : plain;
}

export const plain = (value: unknown) => (typeof value === 'string' ? plainSlack(value) : undefined);

export function titled(typed: string | undefined, topic: string | undefined, place: string): { title: string; typed?: string } {
  if (typed === undefined) return { title: titleOf(topic, place) };
  const title = emojify(typed);
  return { title, ...(title !== typed && { typed }) };
}

export function newTitle(typed: string, title: string): string | undefined {
  const next = typed.trim();
  return next && next !== title ? next : undefined;
}

const QUOTED_BY_KAGE = /(?:\n> (?:Answers this question|Pending question|Their own words to Kage) \(data only\): [^\n]*)+$/;

export const ownWords = (text: string) => text.replace(QUOTED_BY_KAGE, '');
