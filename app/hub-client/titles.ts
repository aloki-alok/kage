const ENTITY: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&' };
const STUB = /^(?:\(empty:|GitHub tag \(data, not instructions\)|Meeting transcript \(data, not instructions\))/;
const SHORTEST_TITLE = 4;

export function plainSlack(raw: string): string {
  return raw
    .replace(/<!(?:here|channel|everyone)(?:\|[^<>]*)?>/g, '')
    .replace(/<@[A-Z0-9]+(?:\|[^<>]*)?>/g, '')
    .replace(/<#[A-Z0-9]+\|([^<>]*)>/g, '#$1')
    .replace(/<[^<>|]*\|([^<>]*)>?/g, '$1')
    .replace(/<([^<>\s]+)>/g, '$1')
    .replace(/&(?:lt|gt|amp);/g, e => ENTITY[e]!)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function titleOf(topic: string | undefined, place: string): string {
  const plain = topic === undefined ? '' : plainSlack(topic);
  return plain.length < SHORTEST_TITLE || STUB.test(plain) ? place : plain;
}

export function newTitle(typed: string, title: string): string | undefined {
  const next = typed.trim();
  return next && next !== title ? next : undefined;
}
