import { useState, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { Tooltip } from './Tooltip.tsx';
import { IconButton } from './Button.tsx';
import { AccentTile } from './Avatar.tsx';
import type { Accent } from './accent.ts';
import type { IconName } from './icons.ts';
import styles from './ListRow.module.css';

export type ListRowData = { id: string; icon: IconName; accent: Accent; title: string; time: string; place: string; unread?: boolean; needs?: boolean; working?: boolean };

type RowProps = { row: ListRowData; current?: boolean; renaming?: boolean; onRename?: (title: string) => void; onSelect: () => void };

function RenameField({ title, onRename }: { title: string; onRename: (title: string) => void }) {
  const [value, setValue] = useState(title);
  return <input className={styles.rename} aria-label="Chat name" value={value} autoFocus onChange={event => setValue(event.target.value)} onBlur={() => onRename(value)} onKeyDown={event => { if (event.key === 'Enter') onRename(value); if (event.key === 'Escape') onRename(title); }} />;
}

export function ListRow({ row, current = false, renaming = false, onRename, onSelect }: RowProps) {
  if (renaming && onRename) return <div className={styles.row} data-accent={row.accent} data-renaming><AccentTile name={row.icon} size={36} /><RenameField title={row.title} onRename={onRename} /></div>;
  return (
    <Tooltip text={row.title} side="right">
      <button type="button" className={styles.row} data-accent={row.accent} aria-current={current || undefined} data-unread={row.unread || undefined} data-needs={row.needs || undefined} onClick={onSelect}>
        <span className={styles.face}><AccentTile name={row.icon} size={36} />{row.working && <i className={styles.pulse} aria-hidden="true" />}</span>
        <span className={styles.title}>{row.title}</span>
        <time className={styles.time} data-working={row.working || undefined}>{row.time}</time>
        <span className={styles.place}>{row.needs && <span className={styles.needs}>Needs you<span className={styles.hidden}>. </span></span>}{row.unread && <span className={styles.hidden}>Unread. </span>}{row.place}</span>
      </button>
    </Tooltip>
  );
}

export function HomeTile({ mark, name, word, accent, count, countLabel, current = false, onSelect }: { mark: ReactNode; name: string; word: string; accent?: Accent; count?: number | undefined; countLabel?: string | undefined; current?: boolean; onSelect: () => void }) {
  return (
    <button type="button" className={styles.tile} data-tile data-accent={accent} aria-current={current || undefined} aria-label={count && countLabel ? `${name}, ${countLabel} waiting` : name} onClick={onSelect}>
      <span className={styles.mark}>
        {mark}
        {count ? <span className={styles.count}>{count}</span> : null}
      </span>
      <span className={styles.word} data-word>{word}</span>
    </button>
  );
}

export function OwnerRow({ name, note, onSettings }: { name: string; note?: string | undefined; onSettings: () => void }) {
  return (
    <div className={styles.owner}>
      <span className={styles.ownerText}><span className={styles.ownerName}>{name}</span>{note && <span className={styles.ownerNote}>{note}</span>}</span>
      <IconButton label="Settings (⌘,)" onClick={onSettings}><Icon name="gear" size={18} /></IconButton>
    </div>
  );
}
