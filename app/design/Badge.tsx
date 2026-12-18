import type { ReactNode } from 'react';
import styles from './Badge.module.css';

export function Badge({ tone = 'default', children }: { tone?: 'default' | 'secondary' | 'outline' | 'needs'; children: ReactNode }) {
  return <span className={styles.badge} data-tone={tone}>{children}</span>;
}
