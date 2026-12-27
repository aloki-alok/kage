import type { ReactNode } from 'react';
import styles from './Quiet.module.css';

export function Quiet({ title, children, composer, foot }: { title: string; children?: ReactNode; composer?: ReactNode; foot?: ReactNode }) {
  return (
    <section className={styles.quiet} data-quiet>
      <h2>{title}</h2>
      <div className={styles.line} role="status">{children}</div>
      {composer && <div className={styles.composer}>{composer}</div>}
      {foot && <div className={styles.foot}>{foot}</div>}
    </section>
  );
}

export function Activity({ children, onStop, onOpen }: { children: string; onStop: () => void; onOpen: () => void }) {
  return (
    <div className={styles.activity}>
      <span className={styles.ripples} aria-hidden><i /><i /><i /></span>
      <button type="button" className={styles.job} title={children} onClick={onOpen}>{children}</button>
      <button type="button" className={styles.stop} onClick={onStop} title="Stop work" aria-label={`Stop work: ${children}`}><span /></button>
    </div>
  );
}
