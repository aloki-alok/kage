import { nextWait, rowId, waitRow, waitTargetId, type SideRow, type Sidebar, type Wait } from '../hub-client/sidebar.ts';

export type PaletteItem = { id: string; group: string; label: string; hint?: string; shortcut?: string; fill?: string; run: () => void };

export type PaletteSources = {
  onClose: () => void;
  sidebar: Sidebar;
  waits: readonly Wait[];
  current?: SideRow;
  phone?: boolean;
  onOpen: (row: SideRow) => void;
  onNextWaiting: () => void;
  onNewChat: () => void;
  onConnectors: () => void;
  onSettings: () => void;
  onMarkUnread: (row: SideRow) => void;
};

const CAP = 5;
const CAPPED = new Set(['Needs you', 'Chats', 'Automations']);

function firstFive<T extends { group: string }>(items: readonly T[]): T[] {
  const seen = new Map<string, number>();
  return items.filter(item => {
    const count = (seen.get(item.group) ?? 0) + 1;
    seen.set(item.group, count);
    return !CAPPED.has(item.group) || count <= CAP;
  });
}

export function allPaletteItems(p: PaletteSources): PaletteItem[] {
  const open = (row: SideRow) => () => { p.onOpen(row); p.onClose(); };
  const act = (label: string, shortcut: string | undefined, run: () => void): PaletteItem => ({ id: `act:${label}`, group: 'Actions', label, ...(shortcut && { shortcut }), run: () => { run(); p.onClose(); } });
  const chats = p.sidebar.chats.flatMap(g => g.rows);
  const somewhere = (row: SideRow, place: string | undefined) => row.connector !== undefined && row.connector !== 'mac' && place !== row.title;
  const hint = (row: SideRow, place: string | undefined) => (!p.phone || somewhere(row, place) ? place : undefined);
  const here = p.current && rowId(p.current), next = nextWait(p.waits, here);
  const elsewhere = next !== undefined && waitRow(next) !== undefined && waitTargetId(next) !== here;
  return [
    ...(p.current && p.current.kind === 'chat' ? [{ id: 'this-chat-unread', group: 'This chat', label: 'Mark as unread', run: () => { p.onMarkUnread(p.current!); p.onClose(); } } satisfies PaletteItem] : []),
    ...(p.phone || !elsewhere ? [] : [{ id: 'act:next-waiting', group: 'This chat', label: 'Next waiting item', shortcut: '⌘J', run: () => { p.onNextWaiting(); p.onClose(); } }]),
    ...p.waits.flatMap(w => { const row = waitRow(w); return row ? [{ id: `wait:${w.id}`, group: 'Needs you', label: w.headline, hint: hint(row, w.place), run: open(row) } satisfies PaletteItem] : []; }),
    { id: `chat:${rowId(p.sidebar.pinned)}`, group: 'Main chat', label: p.sidebar.pinned.title, run: open(p.sidebar.pinned) },
    ...chats.map(row => ({ id: `chat:${rowId(row)}`, group: 'Chats', label: row.title, hint: hint(row, row.place), run: open(row) })),
    ...p.sidebar.archived.filter(row => row.kind === 'chat').map(row => ({ id: `archived:${rowId(row)}`, group: 'Archived', label: row.title, run: open(row) })),
    ...[...p.sidebar.kagelets, ...p.sidebar.jobs].map(row => ({ id: `auto:${rowId(row)}`, group: 'Automations', label: row.title, hint: row.kind === 'kagelet' ? 'Kagelet' : 'Job', run: open(row) })),
    act('New chat', '⌘N', p.onNewChat),
    ...(p.sidebar.archived.some(row => row.kind === 'chat') ? [{ id: 'act:archived', group: 'Actions', label: 'Archived chats', fill: 'archived', run: () => undefined } satisfies PaletteItem] : []),
    act('Open Connectors', undefined, p.onConnectors),
    ...(p.phone ? [] : [act('Open Settings', '⌘,', p.onSettings)]),
  ];
}

export function paletteFilter<T extends { group: string; label: string; hint?: string | undefined }>(all: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? all.filter(i => words.every(w => `${i.group} ${i.label} ${i.hint ?? ''}`.toLowerCase().includes(w))) : firstFive(all.filter(i => i.group !== 'Archived' && i.group !== 'Main chat'));
}

export const paletteItems = (p: PaletteSources, query: string): PaletteItem[] => paletteFilter(allPaletteItems(p), query);
