import { maskSecrets } from './chat.ts';
import { plain, plainSlack, titled } from './titles.ts';
import { ALERT_SAYS, type PhoneAlert } from './phone-alerts.ts';
import { MAIN_CHAT } from './conversations.ts';
import { clipWords, oneLine } from './text.ts';

export const NOTE_KINDS = ['incident', 'setup', 'update', 'result', 'notice'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export type Note = { at: number; text: string; kind: NoteKind; reason?: string };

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

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const argument = /(?:'[^']*(?:'|$)|"(?:\\.|[^"\\])*(?:"|$)|\\.|[^\s'"\\;&|])+/.source;
const assigned = new RegExp(String.raw`(\b[\w-]*(?:password|passwd|token|secret|api[_-]?key)\s*=\s*|--(?:password|token|api-key)\s+)${argument}`, 'gi');
const header = new RegExp(String.raw`(["'])(x-api-key|authorization):\s*.*?\1|(\b(?:x-api-key|authorization):\s*)(?:(?:basic|bearer)\s+)?${argument}`, 'gi');
const userPassword = new RegExp(String.raw`((?:^|\s)(?:-u\s*|--user[=\s]+))(${argument})`, 'g');
const mysqlPassword = new RegExp(String.raw`(\s-p)${argument}`, 'g');

function maskCommand(text: string) {
  const hidden = text
    .replace(header, (_, quote: string, name: string, bare: string) => bare ? bare + '[secret]' : quote + name + ': [secret]' + quote)
    .replace(assigned, '$1[secret]')
    .replace(userPassword, (_, flag: string, pair: string) => {
      const quote = /^(['"])/.exec(pair)?.[1] ?? '';
      return flag + pair.replace(/:.*/, ':[secret]' + quote);
    });
  return /\b(?:mysql|mysqldump|mariadb)\b/.test(hidden) ? hidden.replace(mysqlPassword, '$1[secret]') : hidden;
}

function snippet(value: string, request = false) {
  const command = request && value.startsWith('`') && value.endsWith('`');
  const raw = command ? value.slice(1, -1) : value;
  const line = oneLine(maskSecrets(request ? maskCommand(raw) : raw, []));
  const text = command ? line : plainSlack(request ? lowerFirst(line) : line);
  return clipWords(maskSecrets(text, []), 120);
}

export const noteSays = (note: Note) => reasons.get(note.reason ?? '') ?? KIND_SAYS[note.kind];

function named(lead: string, text: string | false, plain = lead) {
  return text ? `${lead}: ${text}` : plain;
}
const loud = (label: string) => ({ sound: true, buttons: [{ id: 'open' as const, label }] });
const quiet = { sound: false, buttons: [] };

function notePlan(note: Note, previews: boolean) {
  const [first = '', ...rest] = (noteSays(note) ?? '').split(/(?<=\.) /);
  const body = (previews && snippet(note.text)) || rest.join(' ') || 'Open Kage to see it.';
  return { title: first.replace(/\.$/, ''), body, ...(note.kind === 'incident' ? loud('Open') : quiet) };
}

function said(event: NoticeEvent, previews: boolean): Omit<NoticePlan, 'threadId' | 'open'> {
  switch (event.kind) {
    case 'ask': return { title: named(ALERT_SAYS.ask.title, previews && snippet(event.question.replace(/ \(job [0-9a-f]{8}\)$/, ''))), body: ALERT_SAYS.ask.body, ...loud('Answer') };
    case 'card': return { title: named(ALERT_SAYS.card.title, previews && snippet(event.request, true)), body: ALERT_SAYS.card.body, ...loud('Review') };
    case 'failed': return { title: event.main ? ALERT_SAYS.failed.title : named('Kage stopped', previews && snippet(event.title), ALERT_SAYS.failed.title), body: event.main ? 'Check the failed step in the main chat.' : ALERT_SAYS.failed.body, ...loud('Open') };
    case 'reply': return { title: event.main ? 'Kage finished your request' : named('Kage finished', previews && snippet(event.title), ALERT_SAYS.finished.title), body: (previews && snippet(event.preview)) || ALERT_SAYS.finished.body, ...quiet };
    case 'note': return notePlan(event.note, previews);
    case 'runner': return { title: 'Kage cannot run Claude Code', body: 'Open Kage for instructions.', ...loud('Open') };
  }
}

export function phonePlan(alert: PhoneAlert, previews?: boolean) {
  const key = alert.open;
  if (alert.kind === 'ask' || alert.kind === 'card') return noticePlan({ ...alert, key }, previews);
  const row = alert.thread;
  const { title } = titled(row.title, row.topic, row.place ?? '');
  return noticePlan({ kind: alert.kind, key, main: key === MAIN_CHAT, title, preview: plain(row.preview) ?? '' }, previews);
}

export function noticePlan(event: NoticeEvent, previews = true): NoticePlan {
  const plan = said(event, previews);
  return 'key' in event ? { ...plan, threadId: event.key, open: event.key } : { ...plan, threadId: APP_THREAD };
}
