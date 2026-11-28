import type { ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Icon } from './Icon.tsx';
import styles from './Chat.module.css';

export function Bubble({ children }: { children: ReactNode }) {
  return <div className={styles.bubble}>{children}</div>;
}

export function Prose({ children }: { children: ReactNode }) {
  return <div className={styles.prose}>{children}</div>;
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
