import type { ReactNode } from 'react';
import { MagnifyingGlass, NotePencil, WarningCircle } from '@phosphor-icons/react';
import { Button, IconButton } from './Button.tsx';
import { ListRow, type ListRowData } from './ListRow.tsx';
import styles from './ChatList.module.css';

export type ListState = { kind: 'ready'; rows: readonly ListRowData[] } | { kind: 'loading' } | { kind: 'failed'; problem: string; retrying?: boolean };

type ChatListProps = { pinned: ReactNode; state: ListState; current?: string; empty: string; onSelect: (id: string) => void; onSearch: () => void; onNewChat: () => void; onRetry: () => void };

function ListBody({ state, current, empty, onSelect, onRetry }: Pick<ChatListProps, 'state' | 'current' | 'empty' | 'onSelect' | 'onRetry'>) {
  if (state.kind === 'loading') return <div className={styles.bones} aria-busy="true" aria-label="Loading chats">{Array.from({ length: 8 }, (_, i) => <span key={i} className={styles.bone}><i /><i /></span>)}</div>;
  if (state.kind === 'failed') return (
    <div className={styles.failed} role="alert">
      <p><WarningCircle size={16} aria-hidden="true" />{state.problem}</p>
      <Button tone="outline" size="sm" busy={state.retrying ?? false} onClick={onRetry}>Try again</Button>
    </div>
  );
  if (!state.rows.length) return <p className={styles.empty}>{empty}</p>;
  return <ul className={styles.rows}>{state.rows.map(row => <li key={row.id}><ListRow row={row} current={row.id === current} onSelect={() => onSelect(row.id)} /></li>)}</ul>;
}

export function ChatList({ pinned, onSearch, onNewChat, ...body }: ChatListProps) {
  return (
    <nav className={styles.side} aria-label="Chats">
      <div className={styles.top}>
        <IconButton label="Search (⌘K)" onClick={onSearch}><MagnifyingGlass size={18} /></IconButton>
        <IconButton label="New chat (⌘N)" onClick={onNewChat}><NotePencil size={18} /></IconButton>
      </div>
      <div className={styles.pinned}>{pinned}</div>
      <div className={styles.scroll}><ListBody {...body} /></div>
    </nav>
  );
}
