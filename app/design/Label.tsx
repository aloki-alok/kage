import type { ReactNode } from 'react';
import styles from './Label.module.css';

export function Label({ children, aside, as: Tag = 'h3' }: { children: ReactNode; aside?: ReactNode; as?: 'h3' | 'h4' | 'span' }) {
  return (
    <Tag className={styles.label}>
      <span>{children}</span>
      {aside !== undefined && <span className={styles.aside}>{aside}</span>}
    </Tag>
  );
}

export function Count({ n }: { n: number }) {
  return <>{String(n).padStart(2, '0')}</>;
}

export function Dep({ children }: { children: ReactNode }) {
  return <span className={styles.dep}>{children}</span>;
}
