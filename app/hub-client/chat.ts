import { there } from './computer.ts';
import { MAIN_CHAT, type AppAction, type AppCard, type ChatCursor, type ChatEntry, type ChatWhere, type SavedFile, type ThreadLine } from '../../src/core/app-contract.ts';
import { joinFacts, readFacts, withFacts, type Facts } from './file-facts.ts';
import { fetchText, getJson, postJson, timedOut } from './fetch.ts';
import { ownWords } from './titles.ts';
import { emojify } from '../text/emoji.ts';
import { nobodyBehind } from './health.ts';
import { APP_GONE, NOT_RUNNING, NO_ANSWER, SIGNED_OUT, appWords, unanswered, wentWrong } from './words.ts';

export { fetchText };

export type ChatLog = { session: string; next: number; from: number; entries: ChatEntry[]; walk?: string; walked?: string[]; prev?: string; files?: Facts };
type Trouble = { kind: 'signed-out' } | { kind: 'hub-down' } | { kind: 'closed' } | { kind: 'failed'; why: string };
export type CardsRead = { kind: 'cards'; cards: AppCard[] } | Trouble;
export type NotesRead = { kind: 'notes'; notes: Note[] } | Trouble;
export type ChatRead =
  | { kind: 'page'; page: ChatLog }
  | { kind: 'signed-out' }
  | { kind: 'hub-down' }
  | { kind: 'closed' }
  | { kind: 'failed'; why: string };

type Result = Extract<ChatEntry, { kind: 'result' }>;
export type WorkStep = { id: string; tool: string; title: string; detail: string; result?: Pick<Result, 'text' | 'failed' | 'images' | 'shots'> };
export type ChatItem =
  | { kind: 'asked'; key: string; at: number; text: string; who?: string; files?: SavedFile[]; before?: ThreadLine[]; where?: ChatWhere }
  | { kind: 'sent'; key: string; name: string; ref?: string }
  | { kind: 'note' | 'reply' | 'wake' | 'summary'; key: string; text: string; at: number }
  | { kind: 'work'; key: string; at: number; summary: string; state: 'live' | 'done' | 'failed'; took?: string; steps: WorkStep[] };

type Count = { test: (tool: string) => boolean; one: string; many: (n: number) => string };
const COUNTS: Count[] = [
  { test: t => t === 'Bash', one: 'ran 1 command', many: n => `ran ${n} commands` },
  { test: t => t === 'Read', one: 'read 1 file', many: n => `read ${n} files` },
  { test: t => /^(Edit|MultiEdit|Write|NotebookEdit)$/.test(t), one: 'edited 1 file', many: n => `edited ${n} files` },
  { test: t => t === 'Grep' || t === 'Glob', one: 'searched once', many: n => `searched ${n} times` },
  { test: t => /browser|computer|screen/i.test(t), one: 'used the browser once', many: n => `used the browser ${n} times` },
  { test: () => true, one: 'used 1 tool', many: n => `used ${n} tools` },
];

function summaryOf(steps: WorkStep[]): string {
  const counts = new Map<Count, number>();
  for (const s of steps) {
    const kind = COUNTS.find(c => c.test(s.tool))!;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const text = COUNTS.filter(c => counts.has(c)).map(c => (counts.get(c) === 1 ? c.one : c.many(counts.get(c)!))).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function tookText(ms: number): string | undefined {
  const s = Math.round(ms / 1_000);
  if (s < 1) return undefined;
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

type Group = { key: string; steps: WorkStep[]; from: number; to: number };

function workItem(g: Group, last: boolean, working: boolean): ChatItem {
  const live = last && working && g.steps.some(s => !s.result);
  const state = live ? 'live' : g.steps.some(s => s.result?.failed) ? 'failed' : 'done';
  const summary = live ? g.steps.at(-1)!.title || summaryOf(g.steps) : summaryOf(g.steps);
  const took = tookText(g.to - g.from);
  return { kind: 'work', key: g.key, at: g.from, summary, state, ...(took && { took }), steps: g.steps };
}

export function thinking(items: readonly ChatItem[], working: boolean, sent?: { held: boolean }): boolean {
  if (sent) return !sent.held;
  const last = items.at(-1);
  return working && !(last?.kind === 'work' && last.state === 'live');
}

export const NOTE_KINDS = ['incident', 'setup', 'update', 'result', 'notice'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export type Note = { at: number; text: string; kind: NoteKind; reason?: string };
const REPEAT_QUIET_MS = 24 * 60 * 60 * 1000;
export const PLUMBING: ReadonlySet<string> = new Set(['ToolSearch']);

type Shown = ChatEntry | { kind: 'summary'; at: number; text: string };

function shownEntries(entries: readonly ChatEntry[], working: boolean): Shown[] {
  const refused = new Set(entries.flatMap(e => (e.kind === 'result' && e.failed ? [e.of] : [])));
  const delivered = new Set(entries.flatMap(e => (e.kind === 'result' && !e.failed ? [e.of] : [])));
  const shown = (e: ChatEntry) => e.kind === 'sent' ? delivered.has(e.id) : e.kind !== 'reply' || !refused.has(e.id ?? '');
  return spokenByTurn(entries.filter(shown), working);
}

function spokenByTurn(entries: readonly ChatEntry[], working: boolean): Shown[] {
  let turn = 0;
  const lastReply = new Map<number, number>();
  const closing = new Map<number, number>();
  const turnOf = entries.map((e, i) => {
    if (e.kind === 'asked' || e.kind === 'wake') turn++;
    if (e.kind === 'reply') lastReply.set(turn, i);
    if (e.kind !== 'result') closing.set(turn, i);
    return turn;
  });
  const live = working ? turn : undefined;
  const afterReply = (i: number) => entries[i]!.kind === 'note' && i > (lastReply.get(turnOf[i]!) ?? Infinity);
  const tailOf = new Map<number, string[]>();
  entries.forEach((e, i) => { if (e.kind === 'note' && afterReply(i)) tailOf.set(turnOf[i]!, [...tailOf.get(turnOf[i]!) ?? [], e.text]); });
  return entries.flatMap((e, i): Shown[] => {
    const t = turnOf[i]!;
    if (e.kind !== 'note') return [e];
    if (afterReply(i)) {
      const tail = tailOf.get(t);
      tailOf.delete(t);
      return tail ? [{ kind: 'summary', at: e.at, text: tail.join('\n\n') }] : [];
    }
    return !lastReply.has(t) && t !== live && closing.get(t) === i ? [{ kind: 'reply', at: e.at, text: e.text }] : [e];
  });
}

export function chatItems(all: readonly ChatEntry[], working: boolean, notes: readonly Pick<Note, 'at' | 'text'>[] = []): ChatItem[] {
  const entries = shownEntries(all, working);
  const out: (ChatItem | Group)[] = [];
  const steps = new Map<string, { s: WorkStep; g: Group }>();
  const seen = new Map<string, number>();
  const once = (base: string) => {
    const twin = seen.get(base) ?? 0;
    seen.set(base, twin + 1);
    return twin ? `${base}-${twin}` : base;
  };
  let group: Group | undefined;
  let next = 0;
  const shown = new Map<string, number>();
  const notesUntil = (at: number) => {
    for (; next < notes.length && notes[next]!.at <= at; next++) {
      const n = notes[next]!;
      if (n.at - (shown.get(n.text) ?? -Infinity) < REPEAT_QUIET_MS) continue;
      shown.set(n.text, n.at);
      group = undefined;
      out.push({ kind: 'reply', key: once(`note-${n.at}`), text: n.text, at: n.at });
    }
  };
  entries.forEach(e => {
    if (e.kind !== 'result') notesUntil(e.at);
    if (e.kind === 'asked') {
      group = undefined;
      return out.push({ kind: 'asked', key: once(`asked-${e.at}`), at: e.at, text: emojify(ownWords(e.text)), ...(e.who && { who: e.who }), ...(e.files && { files: e.files }), ...(e.before && { before: e.before.map(l => ({ ...l, text: emojify(l.text) })) }), ...(e.where && { where: e.where }) });
    }
    if (e.kind === 'sent') {
      group = undefined;
      return out.push({ kind: 'sent', key: once(`sent-${e.id}`), name: e.name, ...(e.ref && { ref: e.ref }) });
    }
    if (e.kind === 'note' || e.kind === 'reply' || e.kind === 'wake' || e.kind === 'summary') {
      group = undefined;
      return out.push({ kind: e.kind, key: once(`${e.kind === 'note' ? 'said' : e.kind}-${e.at}`), text: e.kind === 'wake' ? emojify(e.text) : e.text, at: e.at });
    }
    if (e.kind === 'result') {
      const found = steps.get(e.of);
      if (!found) return;
      found.s.result = { text: e.text, failed: e.failed, images: e.images, ...(e.shots && { shots: e.shots }) };
      found.g.to = Math.max(found.g.to, e.at);
      return;
    }
    if (e.kind !== 'step' || PLUMBING.has(e.tool)) return;
    if (!group) out.push(group = { key: once(`work-${e.id}`), steps: [], from: e.at, to: e.at });
    const s: WorkStep = { id: e.id, tool: e.tool, title: e.title, detail: e.detail };
    steps.set(e.id, { s, g: group });
    group.steps.push(s);
    group.to = Math.max(group.to, e.at);
  });
  notesUntil(Infinity);
  const lastSaid = out.findLastIndex(item => !('kind' in item) || !item.key.startsWith('note-'));
  return out.map((item, i) => ('kind' in item ? item : workItem(item, i === lastSaid, working)));
}

export function joinPage(log: ChatLog | undefined, page: ChatLog): ChatLog | undefined {
  if (!log) return page;
  if (log.session !== page.session || log.next !== page.from) return undefined;
  return { session: page.session, next: page.next, from: log.from, entries: [...log.entries, ...page.entries], ...(log.walk && { walk: log.walk, walked: log.walked }), ...(log.prev && { prev: log.prev }), ...withFacts(joinFacts(log.files, page.files)) };
}

export function earlierJoin(log: ChatLog, page: ChatLog): ChatLog | undefined {
  const walk = log.walk ?? log.session;
  if (page.session === walk) {
    if (page.from >= log.from) return { ...log, from: 0, ...(page.prev && { prev: page.prev }), ...withFacts(joinFacts(log.files, page.files)) };
    return { ...log, from: page.from, entries: [...page.entries, ...log.entries], ...(page.prev && { prev: page.prev }), ...withFacts(joinFacts(log.files, page.files)) };
  }
  if (page.session !== log.prev) return undefined;
  return { session: log.session, next: log.next, from: page.from, walk: page.session, walked: [...log.walked ?? [], page.session], ...(page.prev && { prev: page.prev }), entries: [...page.entries, ...log.entries], ...withFacts(joinFacts(log.files, page.files)) };
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
export const str = (v: unknown) => typeof v === 'string';
export const num = (v: unknown) => typeof v === 'number';

const isSavedFile = (f: unknown) => isObject(f) && str(f.name) && str(f.type) && (f.ref === undefined || str(f.ref));
const isWhere = (w: unknown): w is ChatWhere => isObject(w) && str(w.place) && (w.channel === undefined || str(w.channel)) && (w.thread === undefined || str(w.thread)) && (w.link === undefined || str(w.link));
const isThreadLine = (l: unknown) => isObject(l) && str(l.who) && str(l.text);

function isEntry(e: unknown): e is ChatEntry {
  if (!isObject(e) || !num(e.at)) return false;
  switch (e.kind) {
    case 'asked': return str(e.text) && (e.who === undefined || str(e.who)) && (e.files === undefined || (Array.isArray(e.files) && e.files.every(isSavedFile)))
      && (e.before === undefined || (Array.isArray(e.before) && e.before.every(isThreadLine))) && (e.where === undefined || isWhere(e.where));
    case 'sent': return str(e.id) && str(e.name) && (e.ref === undefined || str(e.ref));
    case 'note': case 'wake': return str(e.text);
    case 'reply': return str(e.text) && (e.id === undefined || str(e.id));
    case 'step': return str(e.id) && str(e.tool) && str(e.title) && str(e.detail);
    case 'result': return str(e.of) && str(e.text) && typeof e.failed === 'boolean' && num(e.images) && (e.shots === undefined || (Array.isArray(e.shots) && e.shots.length <= 4 && e.shots.every(s => str(s) && /^shots\/[\w.-]+$/.test(s))));
    default: return false;
  }
}

export const UNREADABLE = 'Kage sent something the app could not show. Try again. If it stays, open Settings, then Kage, then More options, and press Update.';

export function trouble(status: number, body: unknown): Trouble | undefined {
  if (status === 401) return { kind: 'signed-out' };
  if (status === 503) return { kind: 'hub-down' };
  if (status !== 200) return { kind: 'failed', why: whyRefused(status, body) };
  return undefined;
}

const isCard = (c: unknown): c is AppCard =>
  isObject(c) && str(c.id) && str(c.key) && str(c.tool) && str(c.preview) && num(c.at) && typeof c.always === 'boolean' && str(c.title)
  && (c.kind === undefined || str(c.kind)) && (c.place === undefined || str(c.place));

export function readCards(status: number, body: unknown): CardsRead {
  const bad = trouble(status, body);
  if (bad) return bad;
  if (!isObject(body) || !Array.isArray(body.rows)) return { kind: 'failed', why: UNREADABLE };
  return { kind: 'cards', cards: body.rows.filter(isCard) };
}

const isNote = (n: unknown): n is Omit<Note, 'kind'> & { kind?: unknown } => isObject(n) && num(n.at) && str(n.text);
const noteKind = (kind: unknown): NoteKind => NOTE_KINDS.find(k => k === kind) ?? 'notice';

export function readNotes(status: number, body: unknown): NotesRead {
  const bad = trouble(status, body);
  if (bad) return bad;
  if (!isObject(body) || !Array.isArray(body.rows)) return { kind: 'failed', why: UNREADABLE };
  return { kind: 'notes', notes: body.rows.filter(isNote).map(n => ({ at: n.at, text: n.text, kind: noteKind(n.kind), ...(str(n.reason) && { reason: n.reason }) })) };
}

export const cardsIn = (cards: readonly AppCard[], chat: { key: string; opens?: string[] }) =>
  chat.key === MAIN_CHAT ? [...cards] : cards.filter(c => c.key === chat.key || chat.opens?.includes(c.key));

export function readChatPage(status: number, body: unknown): ChatRead {
  const bad = trouble(status, body);
  if (bad) return bad;
  if (!isObject(body) || !str(body.session) || !num(body.next) || !num(body.from) || !Array.isArray(body.entries)) return { kind: 'failed', why: UNREADABLE };
  return { kind: 'page', page: { session: String(body.session), next: Number(body.next), from: Number(body.from), entries: body.entries.filter(isEntry), ...(str(body.prev) && { prev: body.prev }), ...withFacts(readFacts(body.files)) } };
}

const CLOSED = APP_GONE;

async function read<T>(path: string, parse: (status: number, body: unknown) => T, closed: T): Promise<T> {
  const got = await getJson(path);
  return got.status === 'closed' ? closed : parse(got.status, got.body);
}

export function fetchChatPage(key: string, at?: ChatCursor): Promise<ChatRead> {
  const query = new URLSearchParams({ key });
  if (at && 'after' in at) query.set('after', String(at.after));
  else if (at && 'tail' in at) query.set('session', at.tail);
  else if (at) { query.set('before', String(at.before)); if (at.session) query.set('session', at.session); }
  return read(`/api/chat?${query}`, readChatPage, { kind: 'closed' });
}

export const fetchCards = (): Promise<CardsRead> => read('/api/cards', readCards, { kind: 'closed' });
export const fetchNotes = (): Promise<NotesRead> => read('/api/notes', readNotes, { kind: 'closed' });

export type ActResult = { ok: true; text?: string; key?: string; held?: true } | { ok: false; why: string; unreached?: true };

const BY_STATUS: Record<number, string> = {
  401: SIGNED_OUT,
  403: `Open the Kage app on ${there('this computer')} and try there.`,
  413: 'That message is too long. Shorten it and send again.',
  503: NOT_RUNNING,
};

const sentence = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? '' : '.'}`;

export function whyRefused(status: number, body: unknown): string {
  if (isObject(body) && str(body.refused)) return sentence(appWords(String(body.refused)));
  if (BY_STATUS[status]) return BY_STATUS[status];
  if (isObject(body) && str(body.error) && status < 500) return sentence(String(body.error));
  return wentWrong(status);
}

export function readAct(status: number, body: unknown): ActResult {
  if (status >= 200 && status < 300 && isObject(body) && !str(body.refused)) return { ok: true, ...(str(body.text) && { text: String(body.text) }), ...(str(body.key) && { key: String(body.key) }), ...(body.held === true && { held: true as const }) };
  return { ok: false, why: whyRefused(status, body) };
}

export async function act(action: AppAction, fields: Record<string, string | boolean | string[]>, signal?: AbortSignal): Promise<ActResult> {
  const got = await postJson(`/api/act/${action}`, fields, signal);
  if (got.status === 'closed' ? timedOut(signal) : unanswered(got.status, got.body)) return { ok: false, why: NO_ANSWER, unreached: true };
  return got.status === 'closed' || nobodyBehind(got.status) ? { ok: false, why: CLOSED, unreached: true } : readAct(got.status, got.body);
}

const dayOf = (at: number) => new Date(at).toDateString();
export const dayLabel = (at: number) => new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

export function dayDividers(items: readonly ChatItem[]): Map<string, string> {
  const out = new Map<string, string>();
  let day: string | undefined;
  for (const item of items) {
    if (!('at' in item) || item.at <= 0) continue;
    const here = dayOf(item.at);
    if (here === day) continue;
    day = here;
    out.set(item.key, dayLabel(item.at));
  }
  return out;
}
