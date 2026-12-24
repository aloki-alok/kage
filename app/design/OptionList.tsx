import type { ReactNode } from 'react';
import styles from './OptionList.module.css';

export function OptionList({ children }: { children: ReactNode }) {
  return <div className={styles.list}>{children}</div>;
}

export function OptionLine({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.line}><span className={styles.label}>{label}</span>{children}</div>;
}
