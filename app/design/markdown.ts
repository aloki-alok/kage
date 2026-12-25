import { emojify } from '../text/emoji.ts';

export type Span =
  | { kind: 'text' | 'bold' | 'italic' | 'strike' | 'code'; text: string }
  | { kind: 'link'; text: string; href: string }
  | { kind: 'mention'; id: string }
  | { kind: 'image'; alt: string; src: string };
export type Block =
  | { kind: 'p' | 'h'; spans: Span[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Span[][]; inner?: Block[][] }
  | { kind: 'code'; text: string }
  | { kind: 'table'; head: Span[][]; rows: Span[][][] }
  | { kind: 'quote'; blocks: Block[] };

const INLINE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\s][^*\n]*)\*|(?<![\w])_([^_\s][^_\n]*)_(?![\w])|\[([^\]\n]+)\]\((https?:\/\/(?:\((?:[^()\s]|\([^()\s]*\))*\)|[^)\s])+)\)|<(https?:\/\/[^|>\s]+)(?:\|([^>\n]+))?>|<@([A-Z0-9]+)>|<#([A-Z0-9]+)\|([^>\n]+)>|(https?:\/\/(?:(?!&[lg]t;)(?:\((?:[^()\s<>|]|\([^()\s<>|]*\))*\)|[^\s<>|)]|\)(?=(?:(?!&[lg]t;)[^\s<>|]){0,200}[^\s<>|.,);:])))+(?<![.,;:]))|(?<![\w])~([^~\s][^~\n]*)~(?![\w])|<!(here|channel|everyone)(?:\|[^>\n]*)?>|<(?!(?:javascript|data|vbscript):)[^<>|\n]+\|([^>\n]+)>|!\[([^\]\n]*)\]\(((?:\/api\/file\?ref=|data:image\/|https?:\/\/)[^)\s]+)\)/g;

const ENTITY: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&' };
const unescape = (text: string) => text.replace(/&(?:lt|gt|amp);/g, e => ENTITY[e]!);
const words = (text: string) => emojify(unescape(text));

function spanOf(m: RegExpExecArray): Span {
  if (m[1] !== undefined) return { kind: 'code', text: unescape(m[1]) };
  if (m[2] !== undefined) return { kind: 'bold', text: words(m[2]) };
  if (m[3] !== undefined) return { kind: 'bold', text: words(m[3]) };
  if (m[4] !== undefined) return { kind: 'italic', text: words(m[4]) };
  if (m[5] !== undefined) return { kind: 'link', text: words(m[5]), href: unescape(m[6]!) };
  if (m[9] !== undefined) return { kind: 'mention', id: m[9] };
  if (m[10] !== undefined) return { kind: 'text', text: `#${words(m[11]!)}` };
  if (m[12] !== undefined) return { kind: 'link', text: words(m[12]), href: unescape(m[12]) };
  if (m[13] !== undefined) return { kind: 'strike', text: words(m[13]) };
  if (m[14] !== undefined) return { kind: 'text', text: `@${m[14]}` };
  if (m[15] !== undefined) return { kind: 'text', text: words(m[15]) };
  if (m[16] !== undefined) return /^https?:/.test(m[17]!) ? { kind: 'link', text: words(m[16]) || words(m[17]!), href: unescape(m[17]!) } : { kind: 'image', alt: words(m[16]), src: unescape(m[17]!) };
  return { kind: 'link', text: words(m[8] ?? m[7]!), href: unescape(m[7]!) };
}

export function markdownSpans(text: string): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ kind: 'text', text: words(text.slice(at, m.index)) });
    out.push(spanOf(m));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ kind: 'text', text: words(text.slice(at)) });
  return out;
}

const FENCE = /^\s*```/;
const TICKS = '```';
const LANGUAGE = /^[\w+-]*$/;

function fencedCode(lines: string[], i: number): { text: string; end: number } {
  const first = lines[i]!.trim().slice(TICKS.length);
  if (first.length >= TICKS.length && first.endsWith(TICKS)) return { text: first.slice(0, -TICKS.length), end: i };
  const body = LANGUAGE.test(first) ? [] : [first];
  while (++i < lines.length && !FENCE.test(lines[i]!)) {
    const line = lines[i]!.trimEnd();
    if (line.endsWith(TICKS)) return { text: [...body, line.slice(0, -TICKS.length)].join('\n'), end: i };
    body.push(lines[i]!);
  }
  return { text: body.join('\n'), end: i };
}
const INDENT = /^\s*/;
const ITEM = /^\s*(?:[-*•◦▪]|(\d+)[.)])\s+(.*)$/;
const HEAD = /^#{1,6}\s+(.*)$/;
const QUOTE = /^\s*(?:>|&gt;) ?(.*)$/;
const PIPE = /^\s*\|/;
const SEPARATOR = /^:?-+:?$/;

function splitRow(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|')) body = body.slice(0, -1);
  return body.split('|').map(cell => cell.trim());
}

function isSeparator(line: string): boolean {
  if (!PIPE.test(line)) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every(cell => SEPARATOR.test(cell));
}

function tableAt(lines: string[], i: number): boolean {
  return PIPE.test(lines[i]!) && i + 1 < lines.length && isSeparator(lines[i + 1]!);
}

function tableBlock(lines: string[], i: number): { block: Block; end: number } {
  const head = splitRow(lines[i]!).map(cell => markdownSpans(cell));
  const rows: Span[][][] = [];
  let j = i + 2;
  while (j < lines.length && PIPE.test(lines[j]!)) {
    const row = splitRow(lines[j]!).map(cell => markdownSpans(cell));
    while (row.length < head.length) row.push([]);
    rows.push(row);
    j++;
  }
  return { block: { kind: 'table', head, rows }, end: j - 1 };
}

const indentOf = (line: string) => INDENT.exec(line)![0].replaceAll('\t', '    ').length;

function innerList(lines: string[], i: number, base: number): { blocks: Block[]; end: number } {
  let end = i;
  while (end + 1 < lines.length && ITEM.test(lines[end + 1]!) && indentOf(lines[end + 1]!) > base) end++;
  return { blocks: markdownBlocks(lines.slice(i, end + 1).join('\n')), end };
}

export function markdownBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: Block[] = [];
  let para: string[] = [], base = 0;
  const flush = () => {
    if (para.length) out.push({ kind: 'p', spans: markdownSpans(para.join('\n')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const item = ITEM.exec(line), head = HEAD.exec(line), table = tableAt(lines, i);
    if (FENCE.test(line) || item || head || table || !line.trim()) flush();
    if (QUOTE.test(line)) {
      flush();
      const inner: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]!); i++) inner.push(QUOTE.exec(lines[i]!)![1]!);
      i--;
      out.push({ kind: 'quote', blocks: markdownBlocks(inner.join('\n')) });
    } else if (table) {
      const built = tableBlock(lines, i);
      out.push(built.block);
      i = built.end;
    } else if (FENCE.test(line)) {
      const code = fencedCode(lines, i);
      out.push({ kind: 'code', text: unescape(code.text) });
      i = code.end;
    } else if (item) {
      const ordered = item[1] !== undefined, last = out.at(-1), spans = markdownSpans(item[2]!);
      if (last?.kind === 'list' && indentOf(line) > base + 1) {
        const nested = innerList(lines, i, base + 1), at = last.items.length - 1;
        last.inner = Object.assign([...last.inner ?? []], { [at]: [...last.inner?.[at] ?? [], ...nested.blocks] });
        i = nested.end;
      } else if (last?.kind === 'list' && last.ordered === ordered) {
        base = indentOf(line);
        last.items.push(spans);
      }
      else {
        base = indentOf(line);
        out.push({ kind: 'list', ordered, start: ordered ? Number(item[1]) : 1, items: [spans] });
      }
    } else if (head) {
      out.push({ kind: 'h', spans: markdownSpans(head[1]!) });
    } else if (line.trim()) {
      para.push(line);
    }
  }
  flush();
  return out;
}
