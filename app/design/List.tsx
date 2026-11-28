import type { ReactNode } from 'react';
import styles from './List.module.css';

export function List({ label, children }: { label: string; children: ReactNode }) {
  return <ul className={styles.list} aria-label={label}>{children}</ul>;
}

type ListRowProps = { mark?: ReactNode; title: string; detail?: string; action?: ReactNode };

export function ListRow({ mark, title, detail, action }: ListRowProps) {
  return (
    <li className={styles.row}>
      {mark}
      <span className={styles.body}>
        <span className={styles.title}>{title}</span>
        {detail && <span className={styles.detail}>{detail}</span>}
      </span>
      {action}
    </li>
  );
}
