import type { ReactNode } from 'react';
import styles from './Frame.module.css';

export function Frame({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.frame}>
      <div className={styles.side}>{side}</div>
      <main className={styles.main}>{children}</main>
    </div>
  );
}
