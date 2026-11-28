import type { ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Icon } from './Icon.tsx';
import { markdownBlocks, type Block, type Span } from './markdown.ts';
import styles from './Chat.module.css';

export function Bubble({ children }: { children: ReactNode }) {
  return <div className={styles.bubble}>{children}</div>;
}

export function Prose({ children }: { children: ReactNode }) {
  return <div className={styles.prose}>{children}</div>;
}

function Spans({ spans }: { spans: Span[] }) {
  return spans.map((s, i) => {
    switch (s.kind) {
      case 'bold': return <strong key={i}>{s.text}</strong>;
      case 'italic': return <em key={i}>{s.text}</em>;
      case 'code': return <code key={i}>{s.text}</code>;
      case 'link': return <a key={i} href={s.href} target="_blank" rel="noreferrer">{s.text}</a>;
      case 'text': return s.text;
    }
  });
}

function MarkdownBlock({ block }: { block: Block }) {
  switch (block.kind) {
    case 'p': return <p><Spans spans={block.spans} /></p>;
    case 'h': return <p className={styles.heading}><Spans spans={block.spans} /></p>;
    case 'code': return <CodeBlock code={block.text} />;
    case 'list': {
      const items = block.items.map((spans, i) => <li key={i}><Spans spans={spans} /></li>);
      return block.ordered ? <ol start={block.start}>{items}</ol> : <ul>{items}</ul>;
    }
  }
}

export function Markdown({ text }: { text: string }) {
  return <div className={styles.prose}>{markdownBlocks(text).map((block, i) => <MarkdownBlock key={i} block={block} />)}</div>;
}

export function CodeBlock({ code }: { code: string }) {
  return <pre className={styles.code} tabIndex={0}><code>{code}</code></pre>;
}

export function Bars({ on, of = 5 }: { on: number; of?: number }) {
  const lit = Math.max(0, Math.min(of, on));
  return (
    <span className={styles.bars} role="img" aria-label={`${lit} of ${of}`}>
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
  const lead = state === 'live' ? <Mark kind="work" /> : state === 'failed' ? <Mark kind="failed" /> : <Bars on={progress} />;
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
