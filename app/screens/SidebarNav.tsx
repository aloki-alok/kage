import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconButton } from '../design/Button.tsx';
import { Glyph } from '../design/Glyph.tsx';
import { KageAvatar, GlyphTile, LogoTile } from '../design/Avatar.tsx';
import { logoFor } from '../design/logos.ts';
import { Spinner } from '../design/Mark.tsx';
import { SearchField, SideBrand, SideGroup, SideMore, SideStatus } from '../design/Nav.tsx';
import { ProfileFooter } from '../design/Profile.tsx';
import { useFlip } from '../design/useFlip.ts';
import type { Manage } from './useManage.ts';
import { SidebarRow } from '../design/SidebarRow.tsx';
import type { GlyphName } from '../design/glyphs.ts';
import type { SideParts } from '../design/Shell.tsx';
import type { RowMark, SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { capRows, matchRows, rowId, sidebarSections } from '../hub-client/sidebar.ts';
import styles from './App.module.css';

const NAME = 'kage';

type Open = { selected?: string; onSelect: (row: SideRow) => void };

const THREAD_GLYPHS: readonly RowMark[] = ['channel', 'dm', 'mail', 'call', 'siri', 'meet', 'code'];
const TILE: Record<'job' | 'kagelet' | 'connector', GlyphName> = { job: 'sched', kagelet: 'sched', connector: 'plug' };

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

type Rows = Open & { manage: Manage; archived?: boolean };

function Row({ row, selected, onSelect, manage, archived = false }: { row: SideRow } & Rows) {
  const menu = manage.menuFor(row, archived);
  return (
    <SidebarRow
      flip={rowId(row)}
      lead={lead(row)} name={row.title} sub={row.sub} waiting={row.waiting} meta={meta(row)} current={rowId(row) === selected}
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

const SHOWN = 5;

function CappedRows({ rows, ...open }: { rows: SideRow[] } & Rows) {
  const [all, setAll] = useState(false);
  const { shown, hidden } = capRows(rows, SHOWN, open.selected);
  return (
    <>
      <Rows rows={all ? rows : shown} {...open} />
      {hidden > 0 && <SideMore label={all ? 'Show fewer' : `Show ${hidden} more`} onClick={() => setAll(a => !a)} />}
    </>
  );
}

function ElsewhereGroup({ rows, ...open }: { rows: SideRow[] } & Rows) {
  if (!rows.length) return null;
  return <SideGroup title="Elsewhere"><CappedRows rows={rows} {...open} /></SideGroup>;
}

function ArchivedGroup({ rows, ...open }: { rows: SideRow[] } & Rows) {
  const [shown, setShown] = useState(false);
  if (!rows.length) return null;
  return (
    <SideGroup title="Archived" count={rows.length}>
      <SideMore label={shown ? 'Hide archived' : `Show ${rows.length} archived`} onClick={() => setShown(s => !s)} />
      {shown && <Rows rows={rows} archived {...open} />}
    </SideGroup>
  );
}

export function useNavState() {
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
  return { searching, setSearching, closeSearch, query, setQuery, input };
}

export type NavState = ReturnType<typeof useNavState>;
export type Home = { working: number; waiting: number; onNextWaiting: () => void; trouble: string[] };

type SideProps = {
  nav: NavState; sidebar: Sidebar; home: Home; composing: boolean; onNew?: () => void; manage: Manage;
  ownerName?: string | undefined; onConnectors: () => void; onSettings: () => void;
  onCollapse: () => void; hidden: boolean; onShow: () => void;
} & Open;

const homeLine = ({ working }: Home) => (working ? `${working} working` : 'Main chat');

function troubleLine(names: string[]): string {
  return names.length === 1 ? `${names[0]} needs a fix` : `${names.length} connections need a fix`;
}

function Status({ home, onConnectors }: { home: Home; onConnectors: () => void }) {
  return (
    <>
      {home.waiting > 0 && <SideStatus tone="waiting" label={`${home.waiting} waiting for you`} action="Next" onClick={home.onNextWaiting} />}
      {home.trouble.length > 0 && <SideStatus tone="trouble" label={troubleLine(home.trouble)} action="Fix" onClick={onConnectors} />}
    </>
  );
}

export function sideParts({ nav, sidebar, home, composing, onNew, manage, ownerName, onConnectors, onSettings, onCollapse, hidden, onShow, ...open }: SideProps): SideParts {
  return {
    hidden, onShow,
    tools: <>
      {onNew && <IconButton label="New chat ⌘N" pressed={composing} onClick={onNew}><Glyph name="pen" /></IconButton>}
      <IconButton label="Search ⌘K" pressed={nav.searching} onClick={() => (nav.searching ? nav.closeSearch() : nav.setSearching(true))}><Glyph name="search" /></IconButton>
      <IconButton label="Hide sidebar" onClick={onCollapse}><Glyph name="side" /></IconButton>
    </>,
    brand: <SideBrand name={NAME} />,
    body: <SidebarBody nav={nav} sidebar={sidebar} home={home} manage={manage} onConnectors={onConnectors} {...open} />,
    foot: <ProfileFooter name={ownerName ?? 'You'} showConnectors={sidebar.connectors.length > 0} onConnectors={onConnectors} onSettings={onSettings} />,
  };
}

function SidebarBody({ nav, sidebar, home, manage, onConnectors, ...open }: { nav: NavState; sidebar: Sidebar; home: Home; manage: Manage; onConnectors: () => void } & Open) {
  const found = nav.query.trim() ? matchRows(sidebar, nav.query) : undefined;
  const sections = sidebarSections(sidebar);
  const rows = { ...open, manage };
  const [main, ...chats] = sections.kage;
  const flipRef = useRef<HTMLDivElement>(null);
  useFlip(flipRef, [...sections.kage, ...sections.elsewhere].map(r => r.key).join('|'));
  return (
    <div ref={flipRef}>
      {nav.searching && <SearchField ref={nav.input} value={nav.query} onChange={nav.setQuery} onClose={nav.closeSearch} />}
      {found ? (
        found.length ? <Group title="Results" rows={found} {...rows} /> : <p className={styles.navNone}>Nothing matches “{nav.query.trim()}”. Try a shorter word.</p>
      ) : (
        <>
          <Status home={home} onConnectors={onConnectors} />
          <SideGroup title="Chats with kage">
            {main && <SidebarRow flip={rowId(main)} lead={<KageAvatar />} name={NAME} sub={homeLine(home)} waiting={main.waiting} meta={meta(main)} current={open.selected === rowId(main)} onSelect={() => open.onSelect(main)} />}
            <CappedRows rows={chats} {...rows} />
          </SideGroup>
          <ElsewhereGroup rows={sections.elsewhere} {...rows} />
          <Group title="Kagelets" rows={sections.kagelets} {...rows} />
          <Group title="Jobs" rows={sidebar.jobs} {...rows} />
          <ArchivedGroup rows={sections.archived} {...rows} />
        </>
      )}
    </div>
  );
}
