import type { Note } from './chat.ts';
import { plainSlack } from './titles.ts';
import { clip } from '../text/emoji.ts';

export type NoticeEvent =
  | { kind: 'ask'; key: string; question: string }
  | { kind: 'card'; key: string; request: string }
  | { kind: 'failed'; key: string; main: boolean; title: string }
  | { kind: 'reply'; key: string; main: boolean; title: string; preview: string }
  | { kind: 'note'; key: string; note: Note }
  | { kind: 'runner' };

export type NoticeButton = { id: 'open'; label: string };
export type NoticePlan = { title: string; body: string; sound: boolean; buttons: NoticeButton[]; threadId: string; open?: string };

const APP_THREAD = 'kage';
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
const KIND_SAYS: Record<Note['kind'], string | undefined> = {
  update: undefined,
  setup: 'Your setup needs a look. Check your setup in Kage.',
  incident: 'Kage hit a problem. Review it in Kage.',
  result: 'A result is ready to review.',
  notice: 'Kage posted a notice.',
};

export const snippet = (value: string) => clip(plainSlack(value.replace(/\s+/g, ' ')), 120);
export const noteSays = (note: Note) => reasons.get(note.reason ?? '') ?? KIND_SAYS[note.kind];

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const named = (lead: string, detail: string, previews: boolean, plain = lead) => (previews && snippet(detail) ? `${lead}: ${snippet(detail)}` : plain);
const loud = (label: string) => ({ sound: true, buttons: [{ id: 'open' as const, label }] });
const quiet = { sound: false, buttons: [] };

function notePlan(note: Note, previews: boolean) {
  const [first = '', ...rest] = (noteSays(note) ?? '').split(/(?<=\.) /);
  const body = (previews && snippet(note.text)) || rest.join(' ') || 'Open Kage to see it.';
  return { title: first.replace(/\.$/, ''), body, ...(note.kind === 'incident' ? loud('Open') : quiet) };
}

function said(event: NoticeEvent, previews: boolean): Omit<NoticePlan, 'threadId' | 'open'> {
  switch (event.kind) {
    case 'ask': return { title: named('Kage has a question', event.question, previews), body: 'Your answer is needed to continue.', ...loud('Answer') };
    case 'card': return { title: named('Kage needs your yes', lowerFirst(event.request), previews), body: 'Review the request in Kage.', ...loud('Review') };
    case 'failed': return { title: event.main ? 'Kage stopped on a failed step' : named('Kage stopped', event.title, previews, 'Kage stopped on a failed step'), body: `Check the failed step in ${event.main ? 'the main chat' : 'this chat'}.`, ...loud('Open') };
    case 'reply': return { title: event.main ? 'Kage finished your request' : named('Kage finished', event.title, previews, 'Kage finished a task'), body: (previews && snippet(event.preview)) || 'Open the chat to read it.', ...quiet };
    case 'note': return notePlan(event.note, previews);
    case 'runner': return { title: 'Kage cannot run Claude Code', body: 'Open Kage for instructions.', ...loud('Open') };
  }
}

export function noticePlan(event: NoticeEvent, previews = false): NoticePlan {
  const plan = said(event, previews);
  return 'key' in event ? { ...plan, threadId: event.key, open: event.key } : { ...plan, threadId: APP_THREAD };
}
