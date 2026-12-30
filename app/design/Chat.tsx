import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Copier } from './copier.ts';
import { Mark } from './Mark.tsx';
import { Icon } from './Icon.tsx';
import { Trace } from './Trace.tsx';
import { FileRow, Picture } from './Files.tsx';
import { markdownBlocks, type Block, type Span } from './markdown.ts';
import styles from './Chat.module.css';

export function Bubble({ children }: { children: ReactNode }) {
  return <div className={styles.bubble} dir="auto">{children}</div>;
}

export type Attachment = { name: string; href?: string; picture?: string; html?: string; mdText?: string; size?: number; width?: number; height?: number; type?: string };

function Shown({ file }: { file: Attachment }) {
  const row = <FileRow name={file.name} href={file.href} size={file.size} type={file.type} />;
  if (file.picture) return <Picture name={file.name} src={file.picture} width={file.width} height={file.height} size={file.size} />;
  if (file.html) return <><iframe className={styles.htmlPreview} src={file.html} sandbox="" title={file.name} loading="lazy" />{row}</>;
  if (file.mdText) return <><div className={styles.mdPreview}><Markdown text={file.mdText} /></div>{row}</>;
  return row;
}

export function Attachments({ files, side = 'end' }: { files: readonly Attachment[]; side?: 'start' | 'end' }) {
  return <div className={styles.attachments} data-side={side}>{files.map((f, i) => <Shown key={i} file={f} />)}</div>;
}

export type QuotedLine = { who: string; text: string };

function Quote({ line }: { line: QuotedLine }) {
  return <blockquote className={styles.quote}>{line.who && <span className={styles.quoteWho}>{line.who}</span>}<span className={styles.quoteText}>{line.text}</span></blockquote>;
}

export function ThreadBefore({ lines }: { lines: readonly QuotedLine[] }) {
  const [first, ...rest] = lines;
  if (!first) return null;
  return (
    <div className={styles.thread}>
      <Quote line={first} />
      {rest.length > 0 && (
        <details className={styles.threadMore}>
          <summary><Icon name="next" /><span>{rest.length} more in the thread</span></summary>
          {rest.map((line, i) => <Quote key={i} line={line} />)}
        </details>
      )}
    </div>
  );
}

export function Prose({ children }: { children: ReactNode }) {
  return <div className={styles.prose}>{children}</div>;
}

type Names = (id: string) => string | undefined;

function Spans({ spans, names }: { spans: Span[]; names?: Names }) {
  return spans.map((s, i) => {
    switch (s.kind) {
      case 'bold': return <strong key={i}>{s.text}</strong>;
      case 'italic': return <em key={i}>{s.text}</em>;
      case 'strike': return <s key={i}>{s.text}</s>;
      case 'code': return <code key={i}>{s.text}</code>;
      case 'link': return <a key={i} href={s.href} target="_blank" rel="noreferrer">{s.text}</a>;
      case 'mention': return <span key={i} className={styles.mention}>@{names?.(s.id) ?? 'someone'}</span>;
      case 'image': return <span key={i} className={styles.inlinePicture}><Picture name={s.alt || 'Picture'} src={s.src} /></span>;
      case 'text': return s.text;
    }
  });
}

function Table({ block, names }: { block: { head: Span[][]; rows: Span[][][] }; names?: Names }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead><tr>{block.head.map((cell, i) => <th key={i}><Spans spans={cell} names={names} /></th>)}</tr></thead>
        <tbody>
          {block.rows.map((row, r) => (
            <tr key={r}>{row.map((cell, c) => <td key={c}><Spans spans={cell} names={names} /></td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarkdownBlock({ block, names }: { block: Block; names?: Names }) {
  switch (block.kind) {
    case 'p': return <p dir="auto"><Spans spans={block.spans} names={names} /></p>;
    case 'h': return <p className={styles.heading} dir="auto"><Spans spans={block.spans} names={names} /></p>;
    case 'code': return <CodeBlock code={block.text} />;
    case 'table': return <Table block={block} names={names} />;
    case 'quote': return <blockquote className={styles.mdQuote}>{block.blocks.map((inner, i) => <MarkdownBlock key={i} block={inner} names={names} />)}</blockquote>;
    case 'list': {
      const items = block.items.map((spans, i) => <li key={i}><Spans spans={spans} names={names} />{block.inner?.[i]?.map((inner, n) => <MarkdownBlock key={n} block={inner} names={names} />)}</li>);
      return block.ordered ? <ol dir="auto" start={block.start}>{items}</ol> : <ul dir="auto">{items}</ul>;
    }
  }
}

export function Markdown({ text, names }: { text: string; names?: Names }) {
  const blocks = useMemo(() => markdownBlocks(text), [text]);
  return <div className={styles.prose}>{blocks.map((block, i) => <MarkdownBlock key={i} block={block} names={names} />)}</div>;
}

const COPIED_MS = 1600;

function CopyCode({ code }: { code: string }) {
  const copy = useContext(Copier), [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  if (!copy) return null;
  return <button type="button" className={styles.copy} aria-live="polite" onClick={() => void copy(code).then(setCopied)}>{copied ? 'Copied' : 'Copy'}</button>;
}

export function CodeBlock({ code, wrap = false }: { code: string; wrap?: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setScrollable(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [code]);
  return <div className={styles.codeBox}><pre ref={ref} className={styles.code} data-wrap={wrap || undefined} tabIndex={scrollable ? 0 : undefined}><code>{code}</code></pre><CopyCode code={code} /></div>;
}

export function Bars({ on, of = 5 }: { on: number; of?: number }) {
  const lit = Math.max(0, Math.min(of, on));
  return (
    <span className={styles.bars} role="img" aria-label={lit === of ? 'Done' : `${lit} of ${of} done`}>
      {'▰'.repeat(lit)}<span className={styles.off}>{'▰'.repeat(of - lit)}</span>
    </span>
  );
}

type StepLineProps = {
  text: string;
  took?: string;
  state: 'live' | 'done' | 'failed';
  progress?: number;
  lines?: readonly string[];
  open?: boolean;
  onOpen?: () => void;
};

export function StepLine({ text, took, state, lines, open = false, onOpen }: StepLineProps) {
  const lead = state === 'live' ? <Mark kind="work" label="Running" /> : state === 'failed' ? <Mark kind="failed" label="Failed" /> : <Mark kind="done" label="Done" />;
  const body = (
    <>
      {lead}
      <span className={styles.stepText}>{text}</span>
      {took && <span className={styles.took}>{took}</span>}
      {onOpen && <span className={styles.stepChevron} data-open={open || undefined} aria-hidden="true"><Icon name="next" /></span>}
    </>
  );
  const shown = state === 'live' && lines && lines.length > 1 ? lines.slice(-3) : undefined;
  const row = onOpen
    ? <button type="button" className={styles.step} data-state={state} aria-expanded={open} onClick={onOpen}>{body}</button>
    : <div className={styles.step} data-state={state}>{body}</div>;
  return shown ? <div className={styles.liveWork}>{row}<div className={styles.liveLines}><Trace steps={shown} now={shown.length - 1} /></div></div> : row;
}
