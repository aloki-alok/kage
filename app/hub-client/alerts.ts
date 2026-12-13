import type { Runner } from './health.ts';
import { cardQuestion, rowId, type SideRow, type Sidebar } from './sidebar.ts';
import type { AppCard } from '../../src/core/app-contract.ts';

export type Alert = { title: string; body: string; key?: string };

const said = (row: SideRow) => (row.sub ? `${row.title} · ${row.sub}` : row.title);
const chatsOf = (s: Sidebar) => s.chats.flatMap(g => g.rows);

export function alertsBetween(before: Sidebar | undefined, after: Sidebar, beforeCards: readonly AppCard[] = [], afterCards: readonly AppCard[] = []): Alert[] {
  if (!before) return [];
  const asked = new Set(before.needs.map(rowId));
  const mutedKeys = new Set(chatsOf(after).filter(r => r.muted).map(r => r.key));
  const newAsks = after.needs.filter(r => !asked.has(rowId(r)) && !mutedKeys.has(r.key));
  const cardIds = new Set(beforeCards.map(c => c.id));
  const newCards = afterCards.filter(c => !cardIds.has(c.id));
  const askingNow = new Set(after.needs.map(r => r.key));
  const wasWorking = new Set(chatsOf(before).filter(r => r.mark === 'work').map(rowId));
  const finished = chatsOf(after).filter(r => wasWorking.has(rowId(r)) && r.mark !== 'work' && r.mark !== 'queued' && r.mark !== 'held' && !askingNow.has(r.key) && !mutedKeys.has(r.key));
  return [
    ...newAsks.map(r => ({ title: 'Kage needs you', body: said(r), key: r.key })),
    ...newCards.map(c => ({ title: 'Kage needs you', body: c.place ? `${cardQuestion(c)} · ${c.place}` : cardQuestion(c), key: c.key })),
    ...finished.map(r => ({ title: 'Kage finished', body: said(r), key: r.key })),
  ];
}

export const badgeCount = (waits: number, runner?: Runner) => waits + (runner?.state === 'failing' ? 1 : 0);

export function runnerAlert(before: Runner | undefined, after: Runner): Alert | undefined {
  if (!before || before.state === 'failing' || before.state === 'unknown' || after.state !== 'failing') return undefined;
  return { title: 'Kage cannot run Claude Code', body: after.fix };
}
