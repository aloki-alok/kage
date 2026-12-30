import type { ReactNode } from 'react';
import { KageAvatar } from './Avatar.tsx';
import { Button } from './Button.tsx';
import { Spinner } from './Mark.tsx';
import styles from './DownState.module.css';

type DownStateProps = { title: string; line: string; chip?: ReactNode; checking: boolean; onRetry: () => void };

export function DownState({ title, line, chip, checking, onRetry }: DownStateProps) {
  return (
    <section className={styles.down} aria-label={title}>
      <div className={styles.icon}><KageAvatar size={64} /></div>
      <div className={styles.said} role="alert">
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.line}>{line}</p>
      </div>
      {chip && <div className={styles.chip}>{chip}</div>}
      <p className={styles.wait} role="status"><Spinner cell={2} />Checking again…</p>
      <Button size="small" busy={checking} onClick={onRetry}>Try again</Button>
    </section>
  );
}

export function PlaceholderRows({ count = 6 }: { count?: number }) {
  return (
    <div className={styles.rows} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={styles.row}><span className={styles.tile} /><span className={styles.bars}><i style={{ width: `${70 - (i % 3) * 14}%` }} /><i style={{ width: `${44 - (i % 2) * 12}%` }} /></span></div>
      ))}
    </div>
  );
}
