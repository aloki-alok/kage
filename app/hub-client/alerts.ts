import { rowId, type SideRow, type Sidebar } from './sidebar.ts';

export type Alert = { title: string; body: string; key: string };

const said = (row: SideRow) => (row.sub ? `${row.title} · ${row.sub}` : row.title);
const chatsOf = (s: Sidebar) => s.chats.flatMap(g => g.rows);

export function alertsBetween(before: Sidebar | undefined, after: Sidebar): Alert[] {
  if (!before) return [];
  const asked = new Set(before.needs.map(rowId));
  const newAsks = after.needs.filter(r => !asked.has(rowId(r)));
  const askingNow = new Set(after.needs.map(r => r.key));
  const wasWorking = new Set(chatsOf(before).filter(r => r.mark === 'work').map(rowId));
  const finished = chatsOf(after).filter(r => wasWorking.has(rowId(r)) && r.mark !== 'work' && !askingNow.has(r.key));
  return [
    ...newAsks.map(r => ({ title: 'Kage needs you', body: said(r), key: rowId(r) })),
    ...finished.map(r => ({ title: 'Kage finished', body: said(r), key: rowId(r) })),
  ];
}

export const badgeCount = (sidebar: Sidebar | undefined, cards: number) => (sidebar?.needs.length ?? 0) + cards;
