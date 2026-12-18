import type { ReactNode } from 'react';
import { Tooltip } from './Tooltip.tsx';
import styles from './ListRow.module.css';

export type ListRowData = { id: string; icon: ReactNode; kind: string; title: string; time: string; place: string; unread?: boolean };

export function ListRow({ row, current = false, onSelect }: { row: ListRowData; current?: boolean; onSelect: () => void }) {
  return (
    <Tooltip text={row.title} side="right">
      <button type="button" className={styles.row} aria-current={current || undefined} data-unread={row.unread || undefined} onClick={onSelect}>
        <span className={styles.icon} role="img" aria-label={row.kind}>{row.icon}</span>
        <span className={styles.title}>{row.title}</span>
        <time className={styles.time}>{row.time}</time>
        <span className={styles.place}>{row.unread && <span className={styles.hidden}>Unread. </span>}{row.place}</span>
      </button>
    </Tooltip>
  );
}

export function PinnedRow({ lead, name, note, current = false, onSelect }: { lead: ReactNode; name: string; note?: ReactNode; current?: boolean; onSelect: () => void }) {
  return (
    <button type="button" className={styles.pinned} aria-current={current || undefined} onClick={onSelect}>
      {lead}
      <span className={styles.name}>{name}</span>
      {note}
    </button>
  );
}
