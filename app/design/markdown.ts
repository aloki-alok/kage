export type Span = { kind: 'text' | 'bold' | 'italic' | 'code'; text: string } | { kind: 'link'; text: string; href: string };
export type Block = { kind: 'p' | 'h'; spans: Span[] } | { kind: 'list'; ordered: boolean; start: number; items: Span[][] } | { kind: 'code'; text: string };

const INLINE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\s][^*\n]*)\*|(?<![\w])_([^_\s][^_\n]*)_(?![\w])|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|<(https?:\/\/[^|>\s]+)(?:\|([^>\n]+))?>/g;

function spanOf(m: RegExpExecArray): Span {
  if (m[1] !== undefined) return { kind: 'code', text: m[1] };
  if (m[2] !== undefined) return { kind: 'bold', text: m[2] };
  if (m[3] !== undefined) return { kind: 'bold', text: m[3] };
  if (m[4] !== undefined) return { kind: 'italic', text: m[4] };
  if (m[5] !== undefined) return { kind: 'link', text: m[5], href: m[6]! };
  return { kind: 'link', text: m[8] ?? m[7]!, href: m[7]! };
}

export function markdownSpans(text: string): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) });
    out.push(spanOf(m));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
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
const ITEM = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/;
const HEAD = /^#{1,6}\s+(.*)$/;

export function markdownBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'p', spans: markdownSpans(para.join('\n')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const item = ITEM.exec(line), head = HEAD.exec(line);
    if (FENCE.test(line) || item || head || !line.trim()) flush();
    if (FENCE.test(line)) {
      const code = fencedCode(lines, i);
      out.push({ kind: 'code', text: code.text });
      i = code.end;
    } else if (item) {
      const ordered = item[1] !== undefined, last = out.at(-1), spans = markdownSpans(item[2]!);
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(spans);
      else out.push({ kind: 'list', ordered, start: ordered ? Number(item[1]) : 1, items: [spans] });
    } else if (head) {
      out.push({ kind: 'h', spans: markdownSpans(head[1]!) });
    } else if (line.trim()) {
      para.push(line);
    }
  }
  flush();
  return out;
}
