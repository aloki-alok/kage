import { useState, type ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Icon } from './Icon.tsx';
import { Lightbox } from './Overlays.tsx';
import { markdownBlocks, type Block, type Span } from './markdown.ts';
import styles from './Chat.module.css';

export function Bubble({ children }: { children: ReactNode }) {
  return <div className={styles.bubble}>{children}</div>;
}

export type Attachment = { name: string; picture?: string };

function Picture({ name, src }: { name: string; src: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <FileChip name={name} />;
  return (
    <Lightbox src={src} name={name}>
      <button type="button" className={styles.thumb} aria-label={`Open ${name}`}>
        <img src={src} alt={name} loading="lazy" onError={() => setBroken(true)} />
      </button>
    </Lightbox>
  );
}

function FileChip({ name }: { name: string }) {
  return <span className={styles.file}><Icon name="file" size={14} /><bdi>{name}</bdi></span>;
}

export function Attachments({ files, side = 'end' }: { files: readonly Attachment[]; side?: 'start' | 'end' }) {
  return (
    <div className={styles.attachments} data-side={side}>
      {files.map((f, i) => f.picture ? <Picture key={i} name={f.name} src={f.picture} /> : <FileChip key={i} name={f.name} />)}
    </div>
  );
}

export type QuotedLine = { who: string; text: string };

function Quote({ line }: { line: QuotedLine }) {
  return <blockquote className={styles.quote}><span className={styles.quoteWho}>{line.who}</span><span className={styles.quoteText}>{line.text}</span></blockquote>;
}

export function ThreadBefore({ lines }: { lines: readonly QuotedLine[] }) {
  const [first, ...rest] = lines;
  if (!first) return null;
  return (
    <div className={styles.thread}>
      <Quote line={first} />
      {rest.length > 0 && (
        <details className={styles.threadMore}>
          <summary><Icon name="next" size={12} /><span>{rest.length} more in the thread</span></summary>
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
    case 'p': return <p><Spans spans={block.spans} names={names} /></p>;
    case 'h': return <p className={styles.heading}><Spans spans={block.spans} names={names} /></p>;
    case 'code': return <CodeBlock code={block.text} />;
    case 'table': return <Table block={block} names={names} />;
    case 'quote': return <blockquote className={styles.mdQuote}>{block.blocks.map((inner, i) => <MarkdownBlock key={i} block={inner} names={names} />)}</blockquote>;
    case 'list': {
      const items = block.items.map((spans, i) => <li key={i}><Spans spans={spans} names={names} /></li>);
      return block.ordered ? <ol start={block.start}>{items}</ol> : <ul>{items}</ul>;
    }
  }
}

export function Markdown({ text, names }: { text: string; names?: Names }) {
  return <div className={styles.prose}>{markdownBlocks(text).map((block, i) => <MarkdownBlock key={i} block={block} names={names} />)}</div>;
}

export function CodeBlock({ code, wrap = false }: { code: string; wrap?: boolean }) {
  return <pre className={styles.code} data-wrap={wrap || undefined} tabIndex={0}><code>{code}</code></pre>;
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
  open?: boolean;
  onOpen?: () => void;
};

export function StepLine({ text, took, state, progress = 5, open = false, onOpen }: StepLineProps) {
  const lead = state === 'live' ? <Mark kind="work" label="Running" /> : state === 'failed' ? <Mark kind="failed" label="Failed" /> : <Bars on={progress} />;
  const body = (
    <>
      {lead}
      <span className={styles.stepText}>{text}</span>
      {took && <span className={styles.took}>{took}</span>}
      {onOpen && <span className={styles.go}><Icon name="next" size={12} /></span>}
    </>
  );
  return onOpen
    ? <button type="button" className={styles.step} data-state={state} aria-expanded={open} onClick={onOpen}>{body}</button>
    : <div className={styles.step} data-state={state}>{body}</div>;
}
