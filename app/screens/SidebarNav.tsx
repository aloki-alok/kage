import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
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
import { recentThreads } from '../hub-client/threads.ts';
import { capRows, matchRows, rowId, sidebarSections } from '../hub-client/sidebar.ts';
import { readPref, writePref } from '../host/prefs.ts';
import styles from './App.module.css';

const NAME = 'Kage';

type Open = { selected?: string; onSelect: (row: SideRow) => void };

const THREAD_GLYPHS: readonly RowMark[] = ['channel', 'dm', 'mail', 'call', 'siri', 'meet', 'code'];
const TILE: Record<'job' | 'kagelet' | 'connector', GlyphName> = { job: 'sched', kagelet: 'siri', connector: 'plug' };

function lead(row: SideRow, unread = false): ReactNode {
  const tile = row.kind === 'job' ? <GlyphTile size={39} name={row.mark === 'watch' ? 'watch' : TILE.job} />
    : row.kind === 'kagelet' || row.kind === 'connector' ? <GlyphTile size={39} name={TILE[row.kind]} />
    : logoFor(row.connector ?? '') ? <LogoTile size={39} src={logoFor(row.connector ?? '')!} />
    : THREAD_GLYPHS.includes(row.mark) ? <GlyphTile size={39} name={row.mark as GlyphName} />
    : row.connector === 'mac' ? <GlyphTile name="mac" size={39} /> : <KageAvatar size={39} />;
  return unread ? <span className={styles.unreadWrap}>{tile}<i className={styles.unreadDot} /></span> : tile;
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
  const seen = Number(readPref(`kage.seen.${row.key}`) ?? 0);
  const unread = row.kind === 'chat' && row.at !== undefined && row.at > seen && rowId(row) !== selected;
  return (
    <SidebarRow
      flip={rowId(row)}
      lead={lead(row, unread)} name={row.title} sub={row.mark === 'work' ? 'Working now' : row.sub?.replace(/[*`_]/g, '')} meta={meta(row)} current={rowId(row) === selected || rowId(row) === activeId}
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

const pinnedFirst = (rows: SideRow[]) => [...rows.filter(r => r.pinned), ...rows.filter(r => !r.pinned)];

function SourceRows({ group, ...open }: { group: Sidebar['chats'][number] } & Rows) {
  const [closed, setClosed] = useState(() => readPref(`kage.side.closed.${group.title}`) === '1');
  const [all, setAll] = useState(false);
  const rows = pinnedFirst(group.rows);
  const { shown, hidden } = capRows(rows, 6, open.selected);
  const visible = all ? rows : shown;
  const toggle = () => { setClosed(c => { writePref(`kage.side.closed.${group.title}`, c ? undefined : '1'); return !c; }); };
  return (
    <section className={styles.sideSection} aria-label={group.title}>
      <button type="button" className={styles.sideHead} aria-expanded={!closed} onClick={toggle}>
        <span className={closed ? styles.sideChev : styles.sideChevOpen}><Glyph name="next" /></span>
        <span>{group.title}</span>
        <span className={styles.sideCount}>{rows.length}</span>
      </button>
      {!closed && <><Rows rows={visible} {...open} />{hidden > 0 && <SideMore label={all ? 'Show fewer' : `Show ${hidden} more`} onClick={() => setAll(a => !a)} />}</>}
    </section>
  );
}

function ChatGroups({ sidebar, ...open }: { sidebar: Sidebar } & Rows) {
  const waiting = sidebar.chats.filter(g => g.title === 'Waiting');
  const threads = recentThreads(sidebar.chats);
  const { shown, hidden } = capRows(pinnedFirst(threads), 12, open.selected);
  const [all, setAll] = useState(false);
  const rest = sidebar.chats.filter(g => g.title === 'Automations');
  return (
    <>
      {waiting.map(g => g.rows.length ? <SideGroup key={g.title} title={g.title} count={g.rows.length}><Rows rows={g.rows} {...open} /></SideGroup> : null)}
      {threads.length > 0 && <SideGroup title="Threads">
        <Rows rows={all ? pinnedFirst(threads) : shown} {...open} />
        {hidden > 0 && <SideMore label={all ? 'Show fewer' : 'All threads'} onClick={() => setAll(!all)} />}
      </SideGroup>}
      {rest.map(g => g.rows.length ? <SourceRows key={g.title} group={g} {...open} /> : null)}
    </>
  );
}

function QuietRows({ rows, label, archived = false, ...open }: { rows: SideRow[]; label: string } & Rows) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const { shown, hidden } = capRows(rows, 0, open.selected);
  const visible = all ? rows : shown;
  const toggle = hidden > 0 && <SideMore label={all ? `Hide ${label}` : `Show ${hidden} ${label}`} onClick={() => setAll(a => !a)} />;
  if (!visible.length) return <SideGroup title={label[0]!.toUpperCase() + label.slice(1)} count={rows.length}>{toggle}</SideGroup>;
  return <SideGroup title={label[0]!.toUpperCase() + label.slice(1)} count={rows.length}><Rows rows={visible} archived={archived} {...open} />{toggle}</SideGroup>;
}

export function useNavState() {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (searching) input.current?.focus(); }, [searching]);
  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus());
  };
  return { searching, setSearching, closeSearch, query, setQuery, input };
}

export type NavState = ReturnType<typeof useNavState>;
export type Home = { working: number; waiting: number };

type SideProps = {
  nav: NavState; sidebar: Sidebar; home: Home; manage: Manage; complete?: boolean; awayLabel?: string;
  ownerName?: string | undefined; onConnectors: () => void; onSettings: () => void;
  onNew: () => void; onCollapse: () => void; hidden: boolean; onShow: () => void;
} & Open;

const homeLine = ({ working, waiting }: Home) => {
  const parts = [working ? `${working} working` : '', waiting ? `${waiting} waiting on you` : ''];
  const line = parts.filter(Boolean).join(' · ');
  return line || 'Main chat';
};

export function sideParts({ nav, sidebar, home, manage, complete, awayLabel, ownerName, onConnectors, onSettings, onNew, onCollapse, hidden, onShow, ...open }: SideProps): SideParts {
  return {
    hidden, onShow,
    onHide: onCollapse,
    tools: <div className={styles.navTools}>
      <button type="button" aria-label="Search chats" aria-pressed={nav.searching} onClick={() => nav.searching ? nav.closeSearch() : nav.setSearching(true)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5" /></svg>
      </button>
      <button type="button" aria-label="New private chat" onClick={onNew}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
      </button>
    </div>,
    body: <SidebarBody nav={nav} sidebar={sidebar} home={home} manage={manage} complete={complete} onConnectors={onConnectors} {...open} />,
    foot: <ProfileFooter name={ownerName ?? 'You'} sub={awayLabel} showConnectors={true} onConnectors={onConnectors} onSettings={onSettings} />,
  };
}

function SidebarBody({ nav, sidebar, home, manage, complete = true, onConnectors, ...open }: { nav: NavState; sidebar: Sidebar; home: Home; manage: Manage; complete?: boolean; onConnectors: () => void } & Open) {
  const found = nav.query.trim() ? matchRows(sidebar, nav.query) : undefined;
  const sections = sidebarSections(sidebar);
  const [hi, setHi] = useState(0);
  const flipRef = useRef<HTMLDivElement>(null);
  useFlip(flipRef, [...sidebar.chats.flatMap(g => g.rows), ...sections.archived].map(r => rowId(r)).join('|'));
  useEffect(() => { setHi(0); }, [nav.query]);
  const activeId = found?.[hi] ? rowId(found[hi]!) : undefined;
  useEffect(() => {
    if (!activeId) return;
    flipRef.current?.querySelector(`[data-flip="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  const rows = { ...open, manage, activeId, onSelect: (r: SideRow) => { if (nav.searching) nav.closeSearch(); return (r.kind === 'connector' ? onConnectors() : open.onSelect(r)); } };
  const main = sidebar.pinned;
  function searchKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!found?.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setHi(h => (h + (event.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const row = found[hi];
      if (row) rows.onSelect(row);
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
          <button className={styles.mainChat} type="button" aria-label="Kage main chat" aria-current={open.selected === rowId(main) || undefined} data-flip={rowId(main)} title={homeLine(home)} onClick={() => rows.onSelect(main)}>
            <span className={styles.brand} data-working={home.working > 0 || undefined}><KageAvatar size={58} /></span>
            <b>{NAME}</b>
            {home.waiting > 0 && <span>{home.waiting} waiting</span>}
          </button>
          <ChatGroups sidebar={sidebar} {...rows} />
          <QuietRows rows={sections.archived} label="archived" archived {...rows} />
        </>
      )}
    </div>
  );
}
