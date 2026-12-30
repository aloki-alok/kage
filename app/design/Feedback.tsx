import type { ReactNode } from 'react';
import { Cast } from './Cast.tsx';
import { Button } from './Button.tsx';
import styles from './Feedback.module.css';

type EmptyProps = { glyph: string; lead: string; children: ReactNode; action?: ReactNode };

export function EmptyState({ glyph, lead, children, action }: EmptyProps) {
  return (
    <div className={styles.empty}>
      <Cast text={glyph} size="glyph" />
      <p className={styles.lead}>{lead}</p>
      <p className={styles.text}>{children}</p>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}

export function Skeleton({ lines }: { lines: number[] }) {
  return (
    <div className={styles.skeleton} role="status" aria-busy="true" aria-label="Loading">
      {lines.map((width, i) => <span key={i} className={styles.bone} style={{ width: `${width}%` }} />)}
    </div>
  );
}

type BannerProps = { children: ReactNode; onRetry?: () => void; retrying?: boolean };

export function Banner({ children, onRetry, retrying = false }: BannerProps) {
  return (
    <div className={styles.banner} role="status">
      <span className={styles.bannerText}>{children}</span>
      {onRetry && <Button size="small" busy={retrying} onClick={onRetry}>Try again</Button>}
    </div>
  );
}
