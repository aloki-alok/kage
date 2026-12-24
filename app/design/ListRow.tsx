import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { Tooltip } from './Tooltip.tsx';
import { Button, IconButton } from './Button.tsx';
import { AccentTile } from './Avatar.tsx';
import type { Accent } from './accent.ts';
import type { IconName } from './icons.ts';
import styles from './ListRow.module.css';

export type ListRowData = { id: string; icon: IconName; accent: Accent; title: string; time: string; place: string; unread?: boolean; needs?: boolean; working?: boolean; pinned?: boolean; unsent?: boolean };

type RowProps = { row: ListRowData; current?: boolean; onSelect: () => void };

export function ListRow({ row, current = false, onSelect }: RowProps) {
  return (
    <Tooltip text={row.title} side="right">
      <button type="button" className={styles.row} data-focus={row.id} data-accent={row.accent} aria-current={current || undefined} data-single={(!row.place && !row.needs && !row.unsent) || undefined} data-unread={row.unread || undefined} data-needs={row.needs || undefined} onClick={onSelect}>
        <span className={styles.face}><AccentTile name={row.icon} size={36} />{row.working && <i className={styles.pulse} aria-hidden="true" />}</span>
        <span className={styles.title}>{row.title}{row.pinned && <span className={styles.pin}><Icon name="pin" size={14} /><span className={styles.hidden}>Pinned</span></span>}</span>
        <time className={styles.time} data-working={row.working || undefined}>{row.time}</time>
        <span className={styles.place}>{row.unsent && <span className={styles.unsent}>Not sent<span className={styles.hidden}>. </span></span>}{row.needs && <span className={styles.needs}>Needs you<span className={styles.hidden}>. </span></span>}{row.unread && <span className={styles.hidden}>Unread. </span>}{row.place}</span>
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
      <span className={styles.word} data-word data-long={word.length > 12 || undefined}>{word}</span>
    </button>
  );
}

type OwnerProps = { name: string; note?: string | undefined; onSettings: () => void; onPhone?: (() => void) | undefined };

export function OwnerRow({ name, note, onSettings, onPhone }: OwnerProps) {
  return (
    <div className={styles.owner}>
      <span className={styles.ownerText}><span className={styles.ownerName}>{name}</span>{note && <span className={styles.ownerNote}>{note}</span>}</span>
      {onPhone && <span className={styles.phoneIcon}><IconButton label="Set up my phone" onClick={onPhone}><Icon name="phone" size={18} /></IconButton></span>}
      <IconButton label="Settings (⌘,)" onClick={onSettings}><Icon name="gear" size={18} /></IconButton>
    </div>
  );
}

export function PhoneNudge({ name, open, onSetUp, onDismiss }: { name: string; open: boolean; onSetUp: () => void; onDismiss: () => void }) {
  return (
    <div className={styles.nudge} data-open={open || undefined} inert={!open}>
      <div className={styles.nudgeClip}>
        <section className={styles.nudgeCard} aria-label={`${name} on your phone`}>
          <span className={styles.nudgeMark}><Icon name="phone" size={20} /></span>
          <div className={styles.nudgeText}><b>Take {name} with you</b><p>Chat, answer and talk from your phone.</p></div>
          <div className={styles.nudgeActs}><Button size="sm" tone="primary" onClick={onSetUp}>Set up my phone</Button><Button size="sm" tone="ghost" onClick={onDismiss}>Not now</Button></div>
        </section>
      </div>
    </div>
  );
}
