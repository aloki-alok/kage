import type { ReactNode } from 'react';
import styles from './Frame.module.css';

type FrameProps = { side: ReactNode; children: ReactNode; sideOpen?: boolean; onSideClose?: () => void };

export function Frame({ side, children, sideOpen, onSideClose }: FrameProps) {
  return (
    <div className={styles.frame} data-side={sideOpen === undefined ? undefined : sideOpen ? 'open' : 'closed'}>
      <div className={styles.side}>{side}</div>
      {onSideClose && <button type="button" className={styles.backdrop} aria-label="Close the sidebar" tabIndex={-1} onClick={onSideClose} />}
      <main className={styles.main}>{children}</main>
    </div>
  );
}

