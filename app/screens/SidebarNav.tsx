import { useEffect, useRef, useState } from 'react';
import { NavGroup, NavHome, NavMore, NavRow, NavTabs, SearchField } from '../design/Nav.tsx';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { matchRows, rowId } from '../hub-client/sidebar.ts';
import styles from './App.module.css';

type Tab = 'chats' | 'automations';
const TABS = [{ id: 'chats', label: 'Chats' }, { id: 'automations', label: 'Automations' }] as const;
const NEEDS_SHOWN = 5;

type Open = { selected?: string; onSelect: (row: SideRow) => void };

function Rows({ rows, selected, onSelect }: { rows: SideRow[] } & Open) {
  return rows.map(row => (
    <NavRow key={rowId(row)} title={row.title} sub={row.sub} mark={row.mark} meta={row.meta} selected={rowId(row) === selected} onSelect={() => onSelect(row)} />
  ));
}

function Group({ title, rows, ...open }: { title: string; rows: SideRow[] } & Open) {
  if (!rows.length) return null;
  return <NavGroup title={title} count={rows.length}><Rows rows={rows} {...open} /></NavGroup>;
}

function Needs({ rows, ...open }: { rows: SideRow[] } & Open) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, NEEDS_SHOWN);
  return (
    <NavGroup title="Needs you" count={rows.length}>
      <Rows rows={shown} {...open} />
      {rows.length > NEEDS_SHOWN && <NavMore label={all ? 'Show fewer' : `Show ${rows.length - NEEDS_SHOWN} more`} onClick={() => setAll(a => !a)} />}
    </NavGroup>
  );
}

function Chats({ sidebar, ...open }: { sidebar: Sidebar } & Open) {
  const [older, setOlder] = useState(false);
  return (
    <>
      <Needs rows={sidebar.needs} {...open} />
      {sidebar.chats.map(group => group.title === 'Older'
        ? <NavGroup key={group.title} title="Older" count={group.rows.length}>
            {older ? <Rows rows={group.rows} {...open} /> : null}
            <NavMore label={older ? 'Hide older chats' : `Show ${group.rows.length} older chats`} onClick={() => setOlder(o => !o)} />
          </NavGroup>
        : <Group key={group.title} title={group.title} rows={group.rows} {...open} />)}
    </>
  );
}

function useSearchKey(input: React.RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !event.metaKey || event.shiftKey || event.altKey || document.querySelector('[role=dialog]')) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [input]);
}

export type Home = { status: string; working: boolean; urgent: boolean };

export function SidebarNav({ sidebar, home, composing, onNew, ...open }: { sidebar: Sidebar; home: Home; composing: boolean; onNew?: () => void } & Open) {
  const [tab, setTab] = useState<Tab>('chats');
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useSearchKey(input);
  const found = query.trim() ? matchRows(sidebar, query) : undefined;
  return (
    <>
      <SearchField ref={input} value={query} onChange={setQuery} />
      <div className={styles.navGap} />
      {onNew && <NavRow title="New chat" mark="compose" meta="⌘N" selected={composing} onSelect={onNew} />}
      <NavHome {...home} selected={open.selected === rowId(sidebar.pinned)} onSelect={() => open.onSelect(sidebar.pinned)} />
      <div className={styles.navGap} />
      {found ? (
        found.length ? <Group title="Results" rows={found} {...open} /> : <p className={styles.navNone}>Nothing matches “{query.trim()}”</p>
      ) : (
        <>
          <NavTabs tabs={TABS} value={tab} onChange={setTab} />
          {tab === 'chats'
            ? <Chats sidebar={sidebar} {...open} />
            : <>
                <Group title="Kagelets" rows={sidebar.kagelets} {...open} />
                <Group title="Jobs" rows={sidebar.jobs} {...open} />
              </>}
        </>
      )}
    </>
  );
}

export function ConnectorsFoot({ rows, selected, onOpen }: { rows: SideRow[]; selected: boolean; onOpen: () => void }) {
  if (!rows.length) return null;
  const off = rows.filter(r => r.meta !== 'on').length;
  return <NavRow title="Connectors" meta={off ? `${off} off` : undefined} mark="plug" selected={selected} onSelect={onOpen} />;
}
