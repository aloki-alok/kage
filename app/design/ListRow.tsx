import { useState, type ReactNode } from 'react';
import { GearSix } from '@phosphor-icons/react';
import { Tooltip } from './Tooltip.tsx';
import { IconButton } from './Button.tsx';
import styles from './ListRow.module.css';

export type ListRowData = { id: string; icon: ReactNode; kind: string; title: string; time: string; place: string; unread?: boolean; needs?: boolean };

type RowProps = { row: ListRowData; current?: boolean; renaming?: boolean; onRename?: (title: string) => void; onSelect: () => void };

function RenameField({ title, onRename }: { title: string; onRename: (title: string) => void }) {
  const [value, setValue] = useState(title);
  return <input className={styles.rename} aria-label="Chat name" value={value} autoFocus onChange={event => setValue(event.target.value)} onBlur={() => onRename(value)} onKeyDown={event => { if (event.key === 'Enter') onRename(value); if (event.key === 'Escape') onRename(title); }} />;
}

export function ListRow({ row, current = false, renaming = false, onRename, onSelect }: RowProps) {
  if (renaming && onRename) return <div className={styles.row} data-renaming><span className={styles.icon} aria-hidden="true">{row.icon}</span><RenameField title={row.title} onRename={onRename} /></div>;
  return (
    <Tooltip text={row.title} side="right">
      <button type="button" className={styles.row} aria-current={current || undefined} data-unread={row.unread || undefined} data-needs={row.needs || undefined} onClick={onSelect}>
        <span className={styles.icon} role="img" aria-label={row.kind}>{row.icon}</span>
        <span className={styles.title}>{row.title}</span>
        <time className={styles.time}>{row.time}</time>
        <span className={styles.place}>{row.needs && <span className={styles.hidden}>Needs you. </span>}{row.unread && <span className={styles.hidden}>Unread. </span>}{row.place}</span>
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

export function OwnerRow({ avatar, name, note, onSettings }: { avatar: ReactNode; name: string; note?: string | undefined; onSettings: () => void }) {
  return (
    <div className={styles.owner}>
      {avatar}
      <span className={styles.ownerText}><span className={styles.ownerName}>{name}</span>{note && <span className={styles.ownerNote}>{note}</span>}</span>
      <IconButton label="Settings (⌘,)" onClick={onSettings}><GearSix size={18} /></IconButton>
    </div>
  );
}
