import { useState, type MouseEvent, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { Button, IconButton } from './Button.tsx';
import { ListRow, type ListRowData } from './ListRow.tsx';
import { Menu, type MenuEntry } from './Menu.tsx';
import { useKeptScroll } from './kept-scroll.ts';
import { useName } from './named.ts';
import styles from './ChatList.module.css';

export type ListState = { kind: 'ready'; rows: readonly ListRowData[] } | { kind: 'loading' } | { kind: 'failed'; problem: string; retrying?: boolean };

type ChatListProps = { head?: ReactNode; home?: ReactNode; title?: string; state: ListState; current?: string | undefined; empty: string; foot?: ReactNode; menuFor?: ((id: string) => readonly MenuEntry[]) | undefined; onSelect: (id: string) => void; onSearch: () => void; searchKey?: string; onNewChat: () => void; onTalk?: (() => void) | undefined; onRetry?: (() => void) | undefined };

const focusRow = (from: HTMLElement) => from.closest('li')?.querySelector<HTMLElement>('[data-focus]')?.focus();

const focusRowAfter = (at: HTMLElement | null) => (at ? () => focusRow(at) : undefined);

function RowItem({ row, current, menuFor, onSelect }: { row: ListRowData; current: boolean; menuFor: ChatListProps['menuFor']; onSelect: () => void }) {
  const [open, setOpen] = useState(false);
  const items = open && menuFor ? menuFor(row.id) : [];
  const ask = (event: MouseEvent) => {
    if (!menuFor?.(row.id).length) return;
    event.preventDefault();
    setOpen(true);
  };
  return (
    <li className={styles.item} onContextMenu={ask}>
      <ListRow row={row} current={current} onSelect={onSelect} />
      {items.length > 0 && <Menu open items={items} onOpenChange={setOpen} trigger={<button type="button" className={styles.menuAt} tabIndex={-1} aria-label={`More for ${row.title}`} ref={focusRowAfter} />} />}
    </li>
  );
}

function ListBody({ state, current, empty, menuFor, onSelect, onRetry, onNewChat }: Pick<ChatListProps, 'state' | 'current' | 'empty' | 'menuFor' | 'onSelect' | 'onRetry'> & { onNewChat?: (() => void) | undefined }) {
  if (state.kind === 'loading') return <div className={styles.bones} role="status" aria-busy="true" aria-label="Loading chats">{Array.from({ length: 8 }, (_, i) => <span key={i} className={styles.bone}><i /><i /></span>)}</div>;
  if (state.kind === 'failed') return (
    <div className={styles.failed} role={onRetry ? 'alert' : undefined}>
      <p>{state.problem}</p>
      {onRetry && <Button tone="outline" size="sm" busy={state.retrying ?? false} onClick={onRetry}>Try again</Button>}
    </div>
  );
  if (!state.rows.length) return onNewChat ? (
    <div className={styles.none}><p className={styles.noneTitle}>No chats yet</p><p>{empty}</p><Button tone="primary" size="large" onClick={onNewChat}>New chat</Button></div>
  ) : <p className={styles.empty}>{empty}</p>;
  return <ul className={styles.rows} aria-label="Tasks">{state.rows.map(row => <RowItem key={row.id} row={row} current={row.id === current} menuFor={menuFor} onSelect={() => onSelect(row.id)} />)}</ul>;
}

export function ChatList({ head, home, title, foot, onSearch, searchKey = '⌘K', onNewChat, onTalk, ...body }: ChatListProps) {
  const scroller = useKeptScroll('list'), offered = Boolean(title) && body.state.kind === 'ready' && !body.state.rows.length, name = useName();
  return (
    <nav className={styles.side} aria-label="Chats" data-page={title ? true : undefined}>
      {home ? <>
        <div className={styles.bar} data-tauri-drag-region>
          <IconButton label={`Search, ${searchKey}`} aria-keyshortcuts={searchKey === '⌘K' ? 'Meta+K' : 'Control+K'} onClick={onSearch}><Icon name="search" size={18} /></IconButton>
          <IconButton label="New chat" onClick={onNewChat}><Icon name="plus" size={18} /></IconButton>
        </div>
        <div className={styles.home}>{home}</div>
      </> : <div className={styles.top} data-tauri-drag-region>
        {title && <h1 className={styles.title}>{title}</h1>}
        {onTalk && <IconButton label={`Call ${name}`} onClick={onTalk}><Icon name="call" size={18} /></IconButton>}
        <IconButton label={title ? 'Search' : `Search, ${searchKey}`} aria-keyshortcuts={searchKey === '⌘K' ? 'Meta+K' : 'Control+K'} onClick={onSearch}><Icon name="search" size={18} /></IconButton>
        {!offered && <IconButton label={title ? 'New chat' : 'New chat, ⌘N'} onClick={onNewChat}><Icon name="plus" size={18} /></IconButton>}
      </div>}
      <div ref={scroller} className={styles.scroll} data-room>{head}<ListBody {...body} {...(offered && { onNewChat })} /></div>
      {foot && <div className={styles.foot}>{foot}</div>}
    </nav>
  );
}
