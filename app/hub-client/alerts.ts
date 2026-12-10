import type { Runner } from './health.ts';
import { rowId, type SideRow, type Sidebar } from './sidebar.ts';

export type Alert = { title: string; body: string };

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
    ...newAsks.map(r => ({ title: 'Kage needs you', body: said(r) })),
    ...finished.map(r => ({ title: 'Kage finished', body: said(r) })),
  ];
}

export const badgeCount = (sidebar: Sidebar | undefined, cards: number, runner?: Runner) => (sidebar?.needs.length ?? 0) + cards + (runner?.state === 'failing' ? 1 : 0);

export function runnerAlert(before: Runner | undefined, after: Runner): Alert | undefined {
  if (!before || before.state === 'failing' || before.state === 'unknown' || after.state !== 'failing') return undefined;
  return { title: 'Kage cannot run Claude Code', body: after.fix };
}
