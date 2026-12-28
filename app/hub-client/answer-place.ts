import { MAIN_CHAT, isSlackThreadKey } from '../../src/core/app-contract.ts';
import { nextWait, type Wait } from './sidebar.ts';

const DM_WITH_KAGE = /^D[A-Z0-9]+:$/;
export const ALLOW = 'Allow once', ALWAYS = 'Always allow this', DENY = 'Deny', SEND = 'Send this draft';
const HELD = 'Waiting. This chat is open in your terminal.';

export const canAnswer = (key: string) => key === MAIN_CHAT || key.startsWith('mac:') || DM_WITH_KAGE.test(key) || isSlackThreadKey(key);

export function answerPlace({ key, place }: Pick<Wait, 'key' | 'place'>): string | undefined {
  if (!isSlackThreadKey(key)) return undefined;
  return key.startsWith('D') ? 'Kage replies in your Slack DM.' : `Kage replies in ${place ?? 'the Slack thread'}, where others can read it.`;
}

export type Choice = { by: 'button'; label: string } | { by: 'words'; text: string } | { by: 'dismiss' };

export const busyLabel = (c: Choice) => (c.by === 'button' ? c.label : c.by === 'words' ? c.text : 'Done elsewhere');

const sendsDraft = (w: Wait, c: Choice) => Boolean(w.draft) && c.by === 'button' && c.label === SEND;

export function requestOf(w: Wait, c: Choice): { action: 'verdict' | 'inbox'; fields: Record<string, string | boolean> } {
  if (w.card) {
    const label = c.by === 'button' ? c.label : DENY;
    return { action: 'verdict', fields: { id: w.card.id, behavior: label === DENY ? 'deny' : 'allow', always: label === ALWAYS } };
  }
  const item = { thread: w.key, when: new Date(w.at).toISOString(), what: w.need?.what ?? w.headline };
  if (c.by === 'dismiss') return { action: 'inbox', fields: { ...item, action: 'skip' } };
  if (sendsDraft(w, c)) return { action: 'inbox', fields: { ...item, action: 'send' } };
  return { action: 'inbox', fields: { ...item, action: 'answer', text: busyLabel(c) } };
}

export function doneWords(w: Wait, c: Choice, reply: { held?: true; text?: string }): string {
  if (reply.held) return reply.text ?? HELD;
  if (c.by === 'dismiss') return `Done elsewhere: ${w.headline}`;
  if (sendsDraft(w, c)) return 'Draft sent';
  if (w.card) return `${busyLabel(c) === DENY ? 'Denied' : 'Allowed'}: ${w.headline}`;
  return `You answered “${busyLabel(c)}”`;
}

export const leavesChat = (w: Wait, c: Choice) => Boolean(w.card) || c.by === 'dismiss' || sendsDraft(w, c);

export function advanceTo(waits: readonly Wait[], answered: string, here: (w: Wait) => boolean): Wait | undefined {
  const rest = waits.filter(w => w.id !== answered);
  return rest.some(here) ? undefined : nextWait(rest);
}

export function whereAsked({ key, link }: Pick<Wait, 'key' | 'link'>): string | undefined {
  if (canAnswer(key) || !link || !URL.canParse(link)) return undefined;
  return ['http:', 'https:'].includes(new URL(link).protocol) ? link : undefined;
}

export type Shown = ReadonlyMap<string, { question: string; chat: string }>;

export function lostDrafts(shown: Shown, chat: string, present: ReadonlySet<string>, textOf: (id: string) => string) {
  return [...shown].flatMap(([id, s]) => (s.chat === chat && !present.has(id) && textOf(id).trim() ? [{ id, question: s.question, text: textOf(id) }] : []));
}

export function waitsHere(left: readonly Wait[], { main, phone, inChat }: { main: boolean; phone: boolean; inChat: (w: Wait) => boolean }): Wait[] {
  return main && !phone ? [...left] : left.filter(inChat);
}

export function typedAnswer(waits: readonly Wait[], { inChat, sent }: { inChat: (w: Wait) => boolean; sent: boolean }) {
  const questions = waits.filter(w => w.kind === 'question' && inChat(w));
  return { questions, shown: sent ? waits.filter(w => !questions.includes(w)) : [...waits] };
}

export const askedIn = (headline: string, chat: string | undefined, place: string | undefined) => [chat, place].find(name => name && name !== headline);
