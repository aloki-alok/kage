import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconButton } from '../design/Button.tsx';
import { Glyph } from '../design/Glyph.tsx';
import { KageAvatar, GlyphTile } from '../design/Avatar.tsx';
import { Spinner } from '../design/Mark.tsx';
import { NewChatButton, SearchField, SideBrand, SideGroup, SideLink, SideMore } from '../design/Nav.tsx';
import { SidebarRow } from '../design/SidebarRow.tsx';
import type { GlyphName } from '../design/glyphs.ts';
import type { SideParts } from '../design/Shell.tsx';
import type { RowMark, SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { matchRows, rowId } from '../hub-client/sidebar.ts';
import styles from './App.module.css';

const NEEDS_SHOWN = 5;
const NAME = 'kage';

type Open = { selected?: string; onSelect: (row: SideRow) => void };

const THREAD_GLYPHS: readonly RowMark[] = ['channel', 'dm', 'mail', 'voice', 'code'];
const TILE: Record<'job' | 'kagelet' | 'connector', GlyphName> = { job: 'sched', kagelet: 'sched', connector: 'plug' };

function lead(row: SideRow): ReactNode {
  if (row.kind === 'job') return <GlyphTile name={row.mark === 'watch' ? 'watch' : TILE.job} />;
  if (row.kind === 'kagelet' || row.kind === 'connector') return <GlyphTile name={TILE[row.kind]} />;
  const glyph = THREAD_GLYPHS.find(g => g === row.mark);
  return glyph ? <GlyphTile name={glyph as GlyphName} /> : <KageAvatar />;
}

function meta(row: SideRow): ReactNode {
  switch (row.mark) {
    case 'needs': return <Glyph name="needs" />;
    case 'failed': return <Glyph name="failed" />;
    case 'pause': return <Glyph name="pause" />;
    case 'work': return <Spinner cell={2} label="Working" />;
    default: return row.meta || undefined;
  }
}

function Row({ row, selected, onSelect }: { row: SideRow } & Open) {
  return <SidebarRow lead={lead(row)} name={row.title} sub={row.sub} meta={meta(row)} current={rowId(row) === selected} onSelect={() => onSelect(row)} />;
}

function Rows({ rows, ...open }: { rows: SideRow[] } & Open) {
  return rows.map(row => <Row key={rowId(row)} row={row} {...open} />);
}

function Group({ title, rows, ...open }: { title: string; rows: SideRow[] } & Open) {
  if (!rows.length) return null;
  return <SideGroup title={title} count={rows.length}><Rows rows={rows} {...open} /></SideGroup>;
}

function Needs({ rows, ...open }: { rows: SideRow[] } & Open) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, NEEDS_SHOWN);
  return (
    <SideGroup title="Needs you" count={rows.length}>
      <Rows rows={shown} {...open} />
      {rows.length > NEEDS_SHOWN && <SideMore label={all ? 'Show fewer' : `Show ${rows.length - NEEDS_SHOWN} more`} onClick={() => setAll(a => !a)} />}
    </SideGroup>
  );
}

function Chats({ sidebar, ...open }: { sidebar: Sidebar } & Open) {
  const [older, setOlder] = useState(false);
  return (
    <>
      <Needs rows={sidebar.needs} {...open} />
      {sidebar.chats.map(group => group.title === 'Older'
        ? <SideGroup key={group.title} title="Older" count={group.rows.length}>
            {older ? <Rows rows={group.rows} {...open} /> : null}
            <SideMore label={older ? 'Hide older chats' : `Show ${group.rows.length} older chats`} onClick={() => setOlder(o => !o)} />
          </SideGroup>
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

type SideProps = { nav: NavState; sidebar: Sidebar; home: Home; composing: boolean; onNew?: () => void; connectorsOpen: boolean; onConnectors: () => void; settingsOpen: boolean; onSettings: () => void; inbox: ReactNode } & Open;

function homeLine({ needs, working }: Home): string {
  const waits = needs ? `${needs} need${needs === 1 ? 's' : ''} you` : '';
  const busy = working ? `${working} working` : '';
  return [waits, busy].filter(Boolean).join(', ') || 'Main chat';
}

export function sideParts({ nav, sidebar, home, composing, onNew, connectorsOpen, onConnectors, settingsOpen, onSettings, inbox, ...open }: SideProps): SideParts {
  const off = sidebar.connectors.filter(r => r.meta !== 'on').length;
  return {
    inbox,
    tools: <IconButton label="Search ⌘K" pressed={nav.searching} onClick={() => (nav.searching ? nav.closeSearch() : nav.setSearching(true))}><Glyph name="search" /></IconButton>,
    brand: <>
      <SideBrand name={NAME} />
      {onNew && <div className={styles.newChat}><NewChatButton name={NAME} pressed={composing} onClick={onNew} /></div>}
    </>,
    body: <SidebarBody nav={nav} sidebar={sidebar} home={home} {...open} />,
    foot: <>
      <SideLink label="Automations" current={nav.automations} onClick={() => nav.setAutomations(on => !on)} />
      {sidebar.connectors.length > 0 && <SideLink label="Connectors" current={connectorsOpen} onClick={onConnectors} />}
      <SideLink label="Settings" current={settingsOpen} onClick={onSettings} />
      {off > 0 && <span className={styles.footMeta}>{off} off</span>}
    </>,
  };
}

function SidebarBody({ nav, sidebar, home, ...open }: { nav: NavState; sidebar: Sidebar; home: Home } & Open) {
  const found = nav.query.trim() ? matchRows(sidebar, nav.query) : undefined;
  const main = sidebar.pinned;
  return (
    <>
      {nav.searching && <SearchField ref={nav.input} value={nav.query} onChange={nav.setQuery} onClose={nav.closeSearch} />}
      <SidebarRow lead={<KageAvatar />} name={NAME} sub={homeLine(home)} meta={meta(main)} current={open.selected === rowId(main)} onSelect={() => open.onSelect(main)} />
      {found ? (
        found.length ? <Group title="Results" rows={found} {...open} /> : <p className={styles.navNone}>Nothing matches “{nav.query.trim()}”. Try a shorter word.</p>
      ) : nav.automations ? (
        <>
          <Group title="Kagelets" rows={sidebar.kagelets} {...open} />
          <Group title="Jobs" rows={sidebar.jobs} {...open} />
        </>
      ) : <Chats sidebar={sidebar} {...open} />}
    </>
  );
}
