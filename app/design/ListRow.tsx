import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { Tooltip } from './Tooltip.tsx';
import { Button, IconButton } from './Button.tsx';
import type { Accent } from './accent.ts';
import type { IconName } from './icons.ts';
import styles from './ListRow.module.css';

export type ListRowData = { id: string; icon: IconName; accent: Accent; title: string; time: string; place: string; unread?: boolean; needs?: boolean; working?: boolean; pinned?: boolean; unsent?: boolean };

type RowProps = { row: ListRowData; current?: boolean; onSelect: () => void };

export function ListRow({ row, current = false, onSelect }: RowProps) {
  return (
    <Tooltip text={[row.title, row.place, row.time].filter(Boolean).join(' · ')} side="right">
      <button type="button" className={styles.row} data-focus={row.id} data-accent={row.accent} aria-current={current || undefined} data-single={(!row.place && !row.needs && !row.unsent) || undefined} data-unsent={row.unsent || undefined} data-unread={row.unread || undefined} data-needs={row.needs || undefined} onClick={onSelect}>
        <span className={styles.face}><Icon name={row.icon} size={16} />{row.working && <i className={styles.pulse} aria-hidden="true" />}</span>
        <span className={styles.title}>{row.title}{row.pinned && <span className={styles.pin}><Icon name="pin" size={14} /><span className={styles.hidden}>Pinned</span></span>}</span>
        <time className={styles.time} data-working={row.working || undefined}>{row.time}</time>
        <span className={styles.place}>{row.unsent && <span className={styles.unsent}>Not sent<span className={styles.hidden}>. </span></span>}{row.needs && <span className={styles.needs}>Needs you<span className={styles.hidden}>. </span></span>}{row.unread && <span className={styles.hidden}>Unread. </span>}{row.place}</span>
      </button>
    </Tooltip>
  );
}

export function HomeTile({ mark, name, accent, count, countLabel, current = false, onSelect }: { mark: ReactNode; name: string; accent?: Accent; count?: number | undefined; countLabel?: string | undefined; current?: boolean; onSelect: () => void }) {
  return (
    <button type="button" className={styles.tile} data-tile data-accent={accent} aria-current={current || undefined} title={name} aria-label={count && countLabel ? `${name}, ${countLabel} waiting` : name} onClick={onSelect}>
      <span className={styles.mark}>{mark}</span>
      {count ? <span className={styles.count}>{count}</span> : null}
    </button>
  );
}

type OwnerProps = { name: string; note?: string | undefined; onSettings: () => void; onConnectors?: (() => void) | undefined; connectedPage?: boolean | undefined; onPhone?: (() => void) | undefined };

export function OwnerRow({ name, note, onSettings, onConnectors, connectedPage, onPhone }: OwnerProps) {
  return (
    <div className={styles.owner}>
      <button type="button" className={styles.initial} title={[name, note].filter(Boolean).join(' · ')} aria-label={[name, note, 'settings'].filter(Boolean).join(', ')} onClick={onSettings} data-note={note || undefined}>{name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</button>
      {onConnectors ? <button type="button" className={styles.connectors} aria-current={connectedPage || undefined} onClick={onConnectors}>Connectors</button> : <span className={styles.ownerName}>{name}</span>}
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
