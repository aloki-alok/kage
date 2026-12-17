import type { Runner } from './health.ts';
import { chatItems, type Note } from './chat.ts';
import { MAIN_ROW, rowId, type Sidebar } from './sidebar.ts';
import type { AppCard } from '../../src/core/app-contract.ts';

export type Alert = { title: string; body: string; key?: string };

const chatsOf = (s: Sidebar) => [s.pinned, ...s.chats.flatMap(g => g.rows)];
const noteBodies = {
  incident: 'Kage reported a problem.',
  setup: 'Your setup has changed.',
  update: 'Kage posted a progress update.',
  result: 'A result is ready to review.',
  notice: 'Kage posted a notice.',
};

const snippet = (value: string) => value.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);

export function noteAlert(before: readonly Note[] | undefined, after: readonly Note[], previews = false): Alert | undefined {
  if (!before || !after.length || after.at(-1)!.at <= (before.at(-1)?.at ?? -Infinity)) return undefined;
  const since = before.at(-1)?.at ?? -Infinity;
  const visible = chatItems([], false, after).filter(item => item.kind === 'reply' && item.at > since);
  const latest = visible.at(-1);
  if (latest?.kind !== 'reply') return undefined;
  const kind = after.findLast(n => n.at === latest.at && n.text === latest.text)?.kind ?? 'notice';
  const body = (previews && snippet(latest.text)) || noteBodies[kind];
  return { title: 'Kage', body, key: MAIN_ROW.key };
}

export function alertBaseline(previous: Sidebar | undefined, current: Sidebar): Sidebar {
  if (!previous || current.pinned.mark !== 'work') return current;
  return { ...current, pinned: { ...current.pinned, preview: previous.pinned.preview } };
}

export function alertsBetween(before: Sidebar | undefined, after: Sidebar, beforeCards?: readonly AppCard[], afterCards: readonly AppCard[] = [], previews = false): Alert[] {
  if (!before) return [];
  const asked = new Set(before.needs.map(rowId));
  const mutedKeys = new Set(chatsOf(after).filter(r => r.muted).map(r => r.key));
  const newAsks = after.needs.filter(r => !asked.has(rowId(r)) && !mutedKeys.has(r.key));
  const cardIds = new Set((beforeCards ?? afterCards).map(c => c.id));
  const newCards = afterCards.filter(c => !cardIds.has(c.id) && !mutedKeys.has(c.key));
  const askingNow = new Set([...after.needs, ...afterCards].map(r => r.key));
  const wasWorking = new Set(chatsOf(before).filter(r => r.mark === 'work').map(rowId));
  const main = after.pinned;
  const failed = main.mark === 'failed' && before.pinned.mark !== 'failed' && !askingNow.has(main.key) && !main.muted;
  const reply = main.preview && main.preview !== before.pinned.preview && main.mark === 'idle' && !askingNow.has(main.key) && !main.muted;
  const finished = chatsOf(after).filter(r => r.kind !== 'main' && wasWorking.has(rowId(r)) && r.mark !== 'work' && r.mark !== 'needs' && r.mark !== 'queued' && r.mark !== 'held' && !askingNow.has(r.key) && !mutedKeys.has(r.key));
  return [
    ...newAsks.map(r => ({ title: 'Kage needs you', body: 'Open Kage to see the update.', key: r.key })),
    ...newCards.map(c => ({ title: 'Kage needs you', body: 'Review a permission request in Kage.', key: c.key })),
    ...(failed ? [{ title: 'Kage ran into a problem', body: 'Check the failed step in the main chat.', key: main.key }] : []),
    ...(reply ? [{ title: 'Kage replied', body: (previews && snippet(main.preview!)) || 'New reply in the main chat.', key: main.key }] : []),
    ...finished.map(r => ({ title: r.mark === 'failed' ? 'Kage ran into a problem' : 'Kage finished', body: (previews && snippet(r.title)) || 'Open Kage to see the update.', key: r.key })),
  ];
}

export const badgeCount = (waits: number, runner?: Runner) => waits + (runner?.state === 'failing' ? 1 : 0);

export function runnerAlert(before: Runner | undefined, after: Runner): Alert | undefined {
  if (!before || before.state === 'failing' || before.state === 'unknown' || after.state !== 'failing') return undefined;
  return { title: 'Kage cannot run Claude Code', body: 'Open Kage for instructions.' };
}
