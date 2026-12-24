import type { Runner } from './health.ts';
import { chatItems, type Note } from './chat.ts';
import { isCommand, MAIN_ROW, rowId, type Sidebar, type SideRow } from './sidebar.ts';
import type { AppCard } from '../../src/core/app-contract.ts';
import { noteSays, type NoticeEvent } from './notify-plan.ts';

const chatsOf = (s: Sidebar) => [s.pinned, ...s.chats.flatMap(g => g.rows)];
const DM_WITH_KAGE = /^D[A-Z0-9]+:$/;
const chatKey = (key: string) => (DM_WITH_KAGE.test(key) ? MAIN_ROW.key : key);

export function noteAlert(before: readonly Note[] | undefined, after: readonly Note[]): Extract<NoticeEvent, { kind: 'note' }> | undefined {
  if (!before || !after.length || after.at(-1)!.at <= (before.at(-1)?.at ?? -Infinity)) return undefined;
  const since = before.at(-1)?.at ?? -Infinity;
  const visible = chatItems([], false, after).filter(item => item.kind === 'reply' && item.at > since);
  const candidates = visible.flatMap(item => {
    if (item.kind !== 'reply') return [];
    const note = after.findLast(n => n.at === item.at && n.text === item.text);
    return note && noteSays(note) ? [note] : [];
  });
  const latest = candidates.findLast(n => n.kind === 'incident') ?? candidates.at(-1);
  return latest && { kind: 'note', key: MAIN_ROW.key, note: latest };
}

function answered(previous: SideRow | undefined, current: SideRow) {
  if (!previous || !current.preview) return false;
  if (current.replyAt === undefined) return current.preview !== previous.preview;
  return current.replyAt > (previous.replyAt ?? 0) && (previous.replyAt !== undefined || current.preview !== previous.preview);
}

export function alertBaseline(previous: Sidebar | undefined, current: Sidebar): Sidebar {
  if (!previous) return current;
  const old = new Map(chatsOf(previous).map(r => [rowId(r), r]));
  const hold = (r: SideRow) => {
    const last = old.get(rowId(r));
    if (!last || r.mark !== 'work') return r;
    return { ...r, preview: last.preview, replyAt: last.replyAt };
  };
  return { ...current, pinned: hold(current.pinned), chats: current.chats.map(g => ({ ...g, rows: g.rows.map(hold) })) };
}

export function alertsBetween(before: Sidebar | undefined, after: Sidebar, beforeCards?: readonly AppCard[], afterCards: readonly AppCard[] = []): NoticeEvent[] {
  if (!before) return [];
  const asked = new Set(before.needs.map(rowId));
  const mutedKeys = new Set(chatsOf(after).filter(r => r.muted).map(r => r.key));
  const newAsks = after.needs.filter(r => !asked.has(rowId(r)) && !mutedKeys.has(chatKey(r.key)));
  const cardIds = new Set((beforeCards ?? afterCards).map(c => c.id));
  const newCards = afterCards.filter(c => !cardIds.has(c.id) && !mutedKeys.has(chatKey(c.key)));
  const askingNow = new Set([...after.needs, ...afterCards].map(r => chatKey(r.key)));
  const prior = new Map(chatsOf(before).map(r => [rowId(r), r]));
  const main = after.pinned;
  const failed = main.mark === 'failed' && before.pinned.mark !== 'failed' && !askingNow.has(main.key) && !main.muted;
  const reply = answered(before.pinned, main) && main.mark === 'idle' && !askingNow.has(main.key) && !main.muted;
  const finished = chatsOf(after).filter(r => {
    if (r.kind === 'main' || askingNow.has(r.key) || mutedKeys.has(r.key)) return false;
    const prev = prior.get(rowId(r));
    if (r.mark === 'failed') return prev?.mark === 'work';
    if (r.connector !== 'mac' && !r.key.startsWith('mac:')) return false;
    return !['work', 'needs', 'queued', 'held'].includes(r.mark) && answered(prev, r);
  });
  return [
    ...newAsks.map((r): NoticeEvent => ({ kind: 'ask', key: chatKey(r.key), question: r.title })),
    ...newCards.map((c): NoticeEvent => ({ kind: 'card', key: chatKey(c.key), request: isCommand(c) ? `\`${c.title}\`` : c.title })),
    ...(failed ? [{ kind: 'failed', key: main.key, main: true, title: main.title } as const] : []),
    ...(reply ? [{ kind: 'reply', key: main.key, main: true, title: main.title, preview: main.preview! } as const] : []),
    ...finished.map((r): NoticeEvent => r.mark === 'failed' ? { kind: 'failed', key: r.key, main: false, title: r.title } : { kind: 'reply', key: r.key, main: false, title: r.title, preview: r.preview || r.title }),
  ];
}

export const badgeCount = (waits: number, runner?: Runner) => waits + (runner?.state === 'failing' ? 1 : 0);

export function runnerAlert(before: Runner | undefined, after: Runner): NoticeEvent | undefined {
  if (!before || before.state === 'failing' || before.state === 'unknown' || after.state !== 'failing') return undefined;
  return { kind: 'runner' };
}
