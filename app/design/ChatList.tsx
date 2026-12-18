import type { ReactNode } from 'react';
import { MagnifyingGlass, Plus, SidebarSimple, WarningCircle } from '@phosphor-icons/react';
import { Button, IconButton } from './Button.tsx';
import { ListRow, type ListRowData } from './ListRow.tsx';
import styles from './ChatList.module.css';

export type ListState = { kind: 'ready'; rows: readonly ListRowData[] } | { kind: 'loading' } | { kind: 'failed'; problem: string; retrying?: boolean };

type ChatListProps = { pinned: ReactNode; state: ListState; current?: string | undefined; empty: string; foot?: ReactNode; renaming?: string | undefined; onRename?: (id: string, title: string) => void; onSelect: (id: string) => void; onSearch: () => void; searchKey?: string; onNewChat: () => void; onRetry: () => void; onHide?: () => void };

function ListBody({ state, current, empty, renaming, onRename, onSelect, onRetry }: Pick<ChatListProps, 'state' | 'current' | 'empty' | 'renaming' | 'onRename' | 'onSelect' | 'onRetry'>) {
  if (state.kind === 'loading') return <div className={styles.bones} aria-busy="true" aria-label="Loading chats">{Array.from({ length: 8 }, (_, i) => <span key={i} className={styles.bone}><i /><i /></span>)}</div>;
  if (state.kind === 'failed') return (
    <div className={styles.failed} role="alert">
      <p><WarningCircle size={16} aria-hidden="true" />{state.problem}</p>
      <Button tone="outline" size="sm" busy={state.retrying ?? false} onClick={onRetry}>Try again</Button>
    </div>
  );
  if (!state.rows.length) return <p className={styles.empty}>{empty}</p>;
  return <ul className={styles.rows} aria-labelledby="chat-list-label">{state.rows.map(row => <li key={row.id}><ListRow row={row} current={row.id === current} renaming={row.id === renaming} {...(onRename && { onRename: (title: string) => onRename(row.id, title) })} onSelect={() => onSelect(row.id)} /></li>)}</ul>;
}

export function ChatList({ pinned, foot, onSearch, searchKey = '⌘K', onNewChat, onHide, ...body }: ChatListProps) {
  return (
    <nav className={styles.side} aria-label="Chats">
      <div className={styles.top} data-tauri-drag-region>
        {onHide && <IconButton label="Hide the sidebar" onClick={onHide}><SidebarSimple size={18} /></IconButton>}
        <IconButton label={`Search (${searchKey})`} onClick={onSearch}><MagnifyingGlass size={18} /></IconButton>
        <IconButton label="New chat (⌘N)" onClick={onNewChat}><Plus size={18} /></IconButton>
      </div>
      <div className={styles.pinned}>{pinned}<h2 id="chat-list-label" className={styles.label}>Tasks</h2></div>
      <div className={styles.scroll}><ListBody {...body} /></div>
      {foot && <div className={styles.foot}>{foot}</div>}
    </nav>
  );
}
