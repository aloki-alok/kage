import type { Runner } from './health.ts';
import type { Note } from './chat.ts';
import { MAIN_ROW, rowId, type Sidebar } from './sidebar.ts';
import type { AppCard } from '../../src/core/app-contract.ts';

export type Alert = { title: string; body: string; key?: string };

const chatsOf = (s: Sidebar) => [s.pinned, ...s.chats.flatMap(g => g.rows)];
const mainActivity = () => ({ title: 'Kage', body: 'New activity in your main chat.', key: MAIN_ROW.key });

export function noteAlert(before: readonly Note[] | undefined, after: readonly Note[]): Alert | undefined {
  if (!before || !after.length || after.at(-1)!.at <= (before.at(-1)?.at ?? -Infinity)) return undefined;
  return mainActivity();
}

export function alertsBetween(before: Sidebar | undefined, after: Sidebar, beforeCards?: readonly AppCard[], afterCards: readonly AppCard[] = []): Alert[] {
  if (!before) return [];
  const asked = new Set(before.needs.map(rowId));
  const mutedKeys = new Set(chatsOf(after).filter(r => r.muted).map(r => r.key));
  const newAsks = after.needs.filter(r => !asked.has(rowId(r)) && !mutedKeys.has(r.key));
  const cardIds = new Set((beforeCards ?? afterCards).map(c => c.id));
  const newCards = afterCards.filter(c => !cardIds.has(c.id) && !mutedKeys.has(c.key));
  const askingNow = new Set([...after.needs, ...afterCards].map(r => r.key));
  const wasWorking = new Set(chatsOf(before).filter(r => r.mark === 'work').map(rowId));
  const finished = chatsOf(after).filter(r => wasWorking.has(rowId(r)) && r.mark !== 'work' && r.mark !== 'needs' && r.mark !== 'queued' && r.mark !== 'held' && !askingNow.has(r.key) && !mutedKeys.has(r.key));
  return [
    ...newAsks.map(r => ({ title: 'Kage needs you', body: 'Open Kage to see the update.', key: r.key })),
    ...newCards.map(c => ({ title: 'Kage needs you', body: 'Review a permission request in Kage.', key: c.key })),
    ...finished.map(r => r.kind === 'main' ? mainActivity() : ({ title: 'Kage finished', body: 'Open Kage to see the update.', key: r.key })),
  ];
}

export const badgeCount = (waits: number, runner?: Runner) => waits + (runner?.state === 'failing' ? 1 : 0);

export function runnerAlert(before: Runner | undefined, after: Runner): Alert | undefined {
  if (!before || before.state === 'failing' || before.state === 'unknown' || after.state !== 'failing') return undefined;
  return { title: 'Kage cannot run Claude Code', body: 'Open Kage for instructions.' };
}
