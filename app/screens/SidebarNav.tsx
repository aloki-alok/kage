import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { IconButton } from '../design/Button.tsx';
import { Glyph } from '../design/Glyph.tsx';
import { KageAvatar, GlyphTile, LogoTile } from '../design/Avatar.tsx';
import { logoFor } from '../design/logos.ts';
import { Spinner } from '../design/Mark.tsx';
import { SearchField, SideGroup, SideMore } from '../design/Nav.tsx';
import { ProfileFooter } from '../design/Profile.tsx';
import { PlaceholderRows } from '../design/DownState.tsx';
import { useFlip } from '../design/useFlip.ts';
import type { Manage } from './useManage.ts';
import { SidebarRow } from '../design/SidebarRow.tsx';
import type { GlyphName } from '../design/glyphs.ts';
import type { SideParts } from '../design/Shell.tsx';
import type { RowMark, SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { capRows, matchRows, rowId, sidebarSections } from '../hub-client/sidebar.ts';
import { readPref, writePref } from '../host/prefs.ts';
import styles from './App.module.css';

const NAME = 'kage';

type Open = { selected?: string; onSelect: (row: SideRow) => void };

const THREAD_GLYPHS: readonly RowMark[] = ['channel', 'dm', 'mail', 'call', 'siri', 'meet', 'code'];
const TILE: Record<'job' | 'kagelet' | 'connector', GlyphName> = { job: 'sched', kagelet: 'siri', connector: 'plug' };

function lead(row: SideRow): ReactNode {
  if (row.kind === 'job') return <GlyphTile name={row.mark === 'watch' ? 'watch' : TILE.job} />;
  if (row.kind === 'kagelet' || row.kind === 'connector') return <GlyphTile name={TILE[row.kind]} />;
  const logo = logoFor(row.connector ?? '');
  if (logo) return <LogoTile src={logo} />;
  const glyph = THREAD_GLYPHS.find(g => g === row.mark);
  return glyph ? <GlyphTile name={glyph as GlyphName} /> : <KageAvatar />;
}

function meta(row: SideRow): ReactNode {
  switch (row.mark) {
    case 'needs': return <Glyph name="needs" />;
    case 'failed': return <Glyph name="failed" />;
    case 'pause': return <Glyph name="pause" />;
    case 'work': return <Spinner cell={3} label="Working" />;
    default: return row.meta || undefined;
  }
}

type Rows = Open & { manage: Manage; archived?: boolean; activeId?: string };

function Row({ row, selected, activeId, onSelect, manage, archived = false }: { row: SideRow } & Rows) {
  const menu = manage.menuFor(row, archived);
  return (
    <SidebarRow
      flip={rowId(row)}
      lead={lead(row)} name={row.title} sub={row.sub} meta={meta(row)} current={rowId(row) === selected || rowId(row) === activeId}
      paused={row.muted === true} archived={archived} leaving={manage.leaving.has(row.key)}
      menu={menu} renaming={manage.renaming === row.key} onRename={title => manage.rename(row, title)}
      onSelect={() => onSelect(row)}
    />
  );
}

function Rows({ rows, ...open }: { rows: SideRow[] } & Rows) {
  return rows.map(row => <Row key={rowId(row)} row={row} {...open} />);
}

function Group({ title, rows, ...open }: { title: string; rows: SideRow[] } & Rows) {
  if (!rows.length) return null;
  return <SideGroup title={title}><Rows rows={rows} {...open} /></SideGroup>;
}

const TODAY_SHOWN = 6;
const pinnedFirst = (rows: SideRow[]) => [...rows.filter(r => r.pinned), ...rows.filter(r => !r.pinned)];

function TodayRows({ group, ...open }: { group: Sidebar['chats'][number] } & Rows) {
  const [all, setAll] = useState(() => readPref('kage.side-today') === 'open');
  const rows = pinnedFirst(group.rows);
  const { shown, hidden } = capRows(rows, TODAY_SHOWN, open.selected);
  const visible = all ? rows : shown;
  return (
    <SideGroup title={group.title} count={rows.length}>
      <Rows rows={visible} {...open} />
      {hidden > 0 && <SideMore label={all ? 'Show fewer' : `Show ${hidden} more`} onClick={() => { setAll(a => !a); writePref('kage.side-today', all ? undefined : 'open'); }} />}
    </SideGroup>
  );
}

function ChatGroups({ sidebar, ...open }: { sidebar: Sidebar } & Rows) {
  const working = sidebar.chats.filter(g => g.title === 'Working');
  const today = sidebar.chats.filter(g => g.title === 'Today');
  const older = sidebar.chats.filter(g => g.title === 'This week' || g.title === 'Older').flatMap(g => g.rows);
  return (
    <>
      {sidebar.needs.length > 0 && <SideGroup title="Needs you" count={sidebar.needs.length}><Rows rows={sidebar.needs} {...open} /></SideGroup>}
      {working.map(g => g.rows.length ? <SideGroup key={g.title} title={g.title} count={g.rows.length}><Rows rows={pinnedFirst(g.rows)} {...open} /></SideGroup> : null)}
      {today.map(g => <TodayRows key={g.title} group={g} {...open} />)}
      <QuietRows rows={older} label="older chats" {...open} />
    </>
  );
}

function QuietRows({ rows, label, archived = false, ...open }: { rows: SideRow[]; label: string } & Rows) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const { shown, hidden } = capRows(rows, 0, open.selected);
  const visible = all ? rows : shown;
  const toggle = hidden > 0 && <SideMore label={all ? `Hide ${label}` : `Show ${hidden} ${label}`} onClick={() => setAll(a => !a)} />;
  if (!visible.length) return toggle || null;
  return <SideGroup title={label[0]!.toUpperCase() + label.slice(1)} count={rows.length}><Rows rows={visible} archived={archived} {...open} />{toggle}</SideGroup>;
}

export function useNavState(onSearch?: () => void) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !event.metaKey || event.shiftKey || event.altKey || document.querySelector('[role=dialog]')) return;
      event.preventDefault();
      onSearch?.();
      setSearching(true);
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onSearch]);
  useEffect(() => { if (searching) input.current?.focus(); }, [searching]);
  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('button[aria-label="Search ⌘K"]')?.focus());
  };
  return { searching, setSearching, closeSearch, query, setQuery, input };
}

export type NavState = ReturnType<typeof useNavState>;
export type Home = { working: number; waiting: number };

type SideProps = {
  nav: NavState; sidebar: Sidebar; home: Home; manage: Manage; complete?: boolean;
  ownerName?: string | undefined; onConnectors: () => void; onSettings: () => void;
  onCollapse: () => void; hidden: boolean; onShow: () => void;
} & Open;

const homeLine = ({ working, waiting }: Home) => {
  const parts = [working ? `${working} working` : '', waiting ? `${waiting} waiting on you` : ''];
  const line = parts.filter(Boolean).join(' · ');
  return line || 'Main chat';
};

export function sideParts({ nav, sidebar, home, manage, complete, ownerName, onConnectors, onSettings, onCollapse, hidden, onShow, ...open }: SideProps): SideParts {
  return {
    hidden, onShow,
    tools: <>
      <IconButton label="Search ⌘K" pressed={nav.searching} onClick={() => (nav.searching ? nav.closeSearch() : nav.setSearching(true))}><Glyph name="search" /></IconButton>
      <IconButton label="Hide sidebar" onClick={onCollapse}><Glyph name="side" /></IconButton>
    </>,
    body: <SidebarBody nav={nav} sidebar={sidebar} home={home} manage={manage} complete={complete} onConnectors={onConnectors} {...open} />,
    foot: <ProfileFooter name={ownerName ?? 'You'} showConnectors={true} onConnectors={onConnectors} onSettings={onSettings} />,
  };
}

function SidebarBody({ nav, sidebar, home, manage, complete = true, onConnectors, ...open }: { nav: NavState; sidebar: Sidebar; home: Home; manage: Manage; complete?: boolean; onConnectors: () => void } & Open) {
  const found = nav.query.trim() ? matchRows(sidebar, nav.query) : undefined;
  const sections = sidebarSections(sidebar);
  const [hi, setHi] = useState(0);
  const flipRef = useRef<HTMLDivElement>(null);
  useFlip(flipRef, sections.elsewhere.map(r => r.key).join('|'));
  useEffect(() => { setHi(0); }, [nav.query]);
  const activeId = found?.[hi] ? rowId(found[hi]!) : undefined;
  useEffect(() => {
    if (!activeId) return;
    flipRef.current?.querySelector(`[data-flip="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  const rows = { ...open, manage, activeId };
  const main = sidebar.pinned;
  function searchKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!found?.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setHi(h => (h + (event.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const row = found[hi];
      if (row) open.onSelect(row);
    }
  }
  function rowKeys(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const host = event.target as HTMLElement;
    const wrap = host.closest('[data-flip]');
    if (!wrap || host.tagName === 'INPUT' || host.tagName === 'TEXTAREA') return;
    const wraps = [...flipRef.current?.querySelectorAll('[data-flip]') ?? []];
    const at = wraps.indexOf(wrap);
    const next = wraps[at + (event.key === 'ArrowDown' ? 1 : -1)]?.querySelector(':scope > button') as HTMLElement | undefined;
    if (next) { event.preventDefault(); next.focus(); }
  }
  return (
    <div ref={flipRef} onKeyDown={rowKeys}>
      {nav.searching && <SearchField ref={nav.input} value={nav.query} onChange={nav.setQuery} onClose={nav.closeSearch} onListKey={searchKey} />}
      {!complete && !found ? <PlaceholderRows /> : found ? (
        found.length ? <Group title="Results" rows={found} {...rows} /> : <p className={styles.navNone}>Nothing matches “{nav.query.trim()}”. Try a shorter word.</p>
      ) : (
        <>
          <SidebarRow flip={rowId(main)} lead={<KageAvatar />} name={NAME} sub={homeLine(home)} meta={meta(main)} current={open.selected === rowId(main)} onSelect={() => open.onSelect(main)} />
          <ChatGroups sidebar={sidebar} {...rows} />
          <QuietRows rows={sections.kagelets} label="kagelets" {...rows} />
          <QuietRows rows={sidebar.jobs} label="jobs" {...rows} />
          <QuietRows rows={sections.archived} label="archived" archived {...rows} />
        </>
      )}
    </div>
  );
}
