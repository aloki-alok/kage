import { useEffect, useRef, useState } from 'react';
import { IconButton } from '../design/Button.tsx';
import { Glyph } from '../design/Glyph.tsx';
import { NavGreeting, NavGroup, NavLink, NavMore, NavRow, SearchField } from '../design/Nav.tsx';
import type { SideParts } from '../design/Shell.tsx';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { matchRows, rowId } from '../hub-client/sidebar.ts';
import { greeting } from './NewChat.tsx';
import styles from './App.module.css';

const NEEDS_SHOWN = 5;

type Open = { selected?: string; onSelect: (row: SideRow) => void };

function Rows({ rows, selected, onSelect }: { rows: SideRow[] } & Open) {
  return rows.map(row => (
    <NavRow key={rowId(row)} title={row.title} sub={row.sub} state={row.mark} meta={row.meta || row.sub} selected={rowId(row) === selected} onSelect={() => onSelect(row)} />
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

export function useNavState() {
  const [automations, setAutomations] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !event.metaKey || event.shiftKey || event.altKey || document.querySelector('[role=dialog]')) return;
      event.preventDefault();
      setSearching(true);
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { if (searching) input.current?.focus(); }, [searching]);
  const closeSearch = () => { setSearching(false); setQuery(''); };
  return { automations, setAutomations, searching, setSearching, closeSearch, query, setQuery, input };
}

export type NavState = ReturnType<typeof useNavState>;
export type Home = { needs: number; working: number };

type SideProps = { nav: NavState; sidebar: Sidebar; home: Home; composing: boolean; onNew?: () => void; connectorsOpen: boolean; onConnectors: () => void; settingsOpen: boolean; onSettings: () => void } & Open;

export function sideParts({ nav, sidebar, home, composing, onNew, connectorsOpen, onConnectors, settingsOpen, onSettings, ...open }: SideProps): SideParts {
  const off = sidebar.connectors.filter(r => r.meta !== 'on').length;
  return {
    tools: <>
      <IconButton label="Search ⌘K" pressed={nav.searching} onClick={() => (nav.searching ? nav.closeSearch() : nav.setSearching(true))}><Glyph name="search" /></IconButton>
      {onNew && <IconButton label="New chat ⌘N" pressed={composing} onClick={onNew}><Glyph name="plus" /></IconButton>}
    </>,
    body: <SidebarBody nav={nav} sidebar={sidebar} home={home} {...open} />,
    foot: <>
      <NavLink label="Automations" current={nav.automations} onClick={() => nav.setAutomations(on => !on)} />
      {sidebar.connectors.length > 0 && <NavLink label="Connectors" current={connectorsOpen} onClick={onConnectors} />}
      <NavLink label="Settings" current={settingsOpen} onClick={onSettings} />
      {off > 0 && <span className={styles.footMeta}>{off} off</span>}
    </>,
  };
}

function SidebarBody({ nav, sidebar, home, ...open }: { nav: NavState; sidebar: Sidebar; home: Home } & Open) {
  const found = nav.query.trim() ? matchRows(sidebar, nav.query) : undefined;
  return (
    <>
      {nav.searching && <SearchField ref={nav.input} value={nav.query} onChange={nav.setQuery} onClose={nav.closeSearch} />}
      <NavGreeting greeting={greeting(new Date().getHours())} {...home} selected={open.selected === rowId(sidebar.pinned)} onSelect={() => open.onSelect(sidebar.pinned)} />
      {found ? (
        found.length ? <Group title="Results" rows={found} {...open} /> : <p className={styles.navNone}>Nothing matches “{nav.query.trim()}”</p>
      ) : nav.automations ? (
        <>
          <Group title="Kagelets" rows={sidebar.kagelets} {...open} />
          <Group title="Jobs" rows={sidebar.jobs} {...open} />
        </>
      ) : <Chats sidebar={sidebar} {...open} />}
    </>
  );
}
