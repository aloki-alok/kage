import type { Runner } from './health.ts';
import { chatItems, type Note } from './chat.ts';
import { MAIN_ROW, rowId, type Sidebar, type SideRow } from './sidebar.ts';
import type { AppCard } from '../../src/core/app-contract.ts';

export type Alert = { title: string; body: string; key?: string };

const chatsOf = (s: Sidebar) => [s.pinned, ...s.chats.flatMap(g => g.rows)];
const reasons = new Map([
  ['slackDown', 'Slack disconnected. Check the connection in Kage.'],
  ['emailHeld', 'An email was held for your review.'],
  ['whatsappHeld', 'A WhatsApp message was held for your review.'],
  ['whatsappDown', 'WhatsApp disconnected. Kage may miss mentions.'],
  ['afkHeld', 'Review a reply that Kage held while you were away.'],
  ['followHeld', 'Kage held a reply for your review.'],
  ['jobsOverBudget', 'Scheduled work paused at the spending limit.'],
  ['eventJobsPaused', 'Event jobs paused. Review their triggers.'],
  ['githubFixSpent', 'A pull request still needs a fix.'],
  ['githubMergeRefused', 'A release needs a manual merge.'],
  ['meetingFailed', 'A meeting transcript failed. Send it again.'],
  ['emailReplyFailed', 'An email reply did not go out.'],
  ['smsReplyFailed', 'A text reply did not go out.'],
  ['githubNeedsPerson', 'A pull request needs a human review.'],
  ['githubSweepNeedsPerson', 'A pull request needs a human review.'],
  ['settingsRejected', 'Kage kept the previous settings. Check the latest changes.'],
  ['scopesMissing', 'Slack needs additional permissions.'],
  ['failuresRepeat', 'A check failed repeatedly. Review the errors in Kage.'],
  ['doctorFailing', 'A health check failed twice. Review the suggested fix.'],
  ['afkP0', 'An urgent message needs your attention.'],
  ['followMissed', 'A message went unanswered.'],
]);

function noticeBody(note: Note) {
  const reason = reasons.get(note.reason ?? '');
  if (reason) return reason;
  switch (note.kind) {
    case 'update': return undefined;
    case 'setup': return 'Check your setup in Kage.';
    case 'incident': return 'Review a problem in Kage.';
    case 'result': return 'A result is ready to review.';
    case 'notice': return 'Kage posted a notice.';
  }
}

const snippet = (value: string) => value.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);

export function noteAlert(before: readonly Note[] | undefined, after: readonly Note[], previews = false): Alert | undefined {
  if (!before || !after.length || after.at(-1)!.at <= (before.at(-1)?.at ?? -Infinity)) return undefined;
  const since = before.at(-1)?.at ?? -Infinity;
  const visible = chatItems([], false, after).filter(item => item.kind === 'reply' && item.at > since);
  const candidates = visible.flatMap(item => {
    if (item.kind !== 'reply') return [];
    const note = after.findLast(n => n.at === item.at && n.text === item.text);
    return note && noticeBody(note) ? [note] : [];
  });
  const latest = candidates.findLast(n => n.kind === 'incident') ?? candidates.at(-1);
  if (!latest) return undefined;
  const body = (previews && snippet(latest.text)) || noticeBody(latest)!;
  return { title: 'Kage', body, key: MAIN_ROW.key };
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

export function alertsBetween(before: Sidebar | undefined, after: Sidebar, beforeCards?: readonly AppCard[], afterCards: readonly AppCard[] = [], previews = false): Alert[] {
  if (!before) return [];
  const asked = new Set(before.needs.map(rowId));
  const mutedKeys = new Set(chatsOf(after).filter(r => r.muted).map(r => r.key));
  const newAsks = after.needs.filter(r => !asked.has(rowId(r)) && !mutedKeys.has(r.key));
  const cardIds = new Set((beforeCards ?? afterCards).map(c => c.id));
  const newCards = afterCards.filter(c => !cardIds.has(c.id) && !mutedKeys.has(c.key));
  const askingNow = new Set([...after.needs, ...afterCards].map(r => r.key));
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
    ...newAsks.map(r => ({ title: 'Kage has a question', body: (previews && snippet(r.title)) || 'Your answer is needed to continue.', key: r.key })),
    ...newCards.map(c => ({ title: 'Kage needs you', body: 'Review a permission request in Kage.', key: c.key })),
    ...(failed ? [{ title: 'Kage ran into a problem', body: 'Check the failed step in the main chat.', key: main.key }] : []),
    ...(reply ? [{ title: 'Kage replied', body: (previews && snippet(main.preview!)) || 'New reply in the main chat.', key: main.key }] : []),
    ...finished.map(r => ({ title: r.mark === 'failed' ? 'Kage ran into a problem' : 'Kage replied', body: (previews && snippet(r.preview || r.title)) || (r.mark === 'failed' ? 'Check the failed step in this thread.' : 'New reply in a private chat.'), key: r.key })),
  ];
}

export const badgeCount = (waits: number, runner?: Runner) => waits + (runner?.state === 'failing' ? 1 : 0);

export function runnerAlert(before: Runner | undefined, after: Runner): Alert | undefined {
  if (!before || before.state === 'failing' || before.state === 'unknown' || after.state !== 'failing') return undefined;
  return { title: 'Kage cannot run Claude Code', body: 'Open Kage for instructions.' };
}
