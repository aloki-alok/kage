import type { ReactNode } from 'react';
import styles from './components.module.css';

export function Block({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return <section className={styles.block} data-wide={wide || undefined}><h2>{title}</h2>{children}</section>;
}
