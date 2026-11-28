import { MAIN_CHAT, type AppAction, type AppCard, type ChatEntry } from '../../src/core/app-contract.ts';

export type ChatLog = { session: string; next: number; entries: ChatEntry[] };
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
export type WorkStep = { id: string; tool: string; title: string; detail: string; result?: Pick<Result, 'text' | 'failed' | 'images'> };
export type ChatItem =
  | { kind: 'asked' | 'note' | 'reply'; key: string; text: string }
  | { kind: 'work'; key: string; summary: string; state: 'live' | 'done' | 'failed'; took?: string; steps: WorkStep[] };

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
  return { kind: 'work', key: g.key, summary, state, ...(took && { took }), steps: g.steps };
}

export type Note = { at: number; text: string };

export function chatItems(entries: readonly ChatEntry[], working: boolean, notes: readonly Note[] = []): ChatItem[] {
  const out: (ChatItem | Group)[] = [];
  const steps = new Map<string, { s: WorkStep; g: Group }>();
  const seen = new Map<number, number>();
  let group: Group | undefined;
  let next = 0;
  const notesUntil = (at: number) => {
    for (; next < notes.length && notes[next]!.at <= at; next++) {
      const n = notes[next]!, twin = seen.get(n.at) ?? 0;
      seen.set(n.at, twin + 1);
      group = undefined;
      out.push({ kind: 'reply', key: twin ? `note-${n.at}-${twin}` : `note-${n.at}`, text: n.text });
    }
  };
  entries.forEach((e, i) => {
    if (e.kind !== 'result') notesUntil(e.at);
    if (e.kind === 'asked' || e.kind === 'note' || e.kind === 'reply') {
      group = undefined;
      return out.push({ kind: e.kind, key: `${i}`, text: e.text });
    }
    if (e.kind === 'result') {
      const found = steps.get(e.of);
      if (!found) return;
      found.s.result = { text: e.text, failed: e.failed, images: e.images };
      found.g.to = Math.max(found.g.to, e.at);
      return;
    }
    if (e.kind !== 'step') return;
    if (!group) out.push(group = { key: `${i}`, steps: [], from: e.at, to: e.at });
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
  if (log.session !== page.session) return undefined;
  return { session: page.session, next: page.next, entries: [...log.entries, ...page.entries] };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const str = (v: unknown) => typeof v === 'string';
const num = (v: unknown) => typeof v === 'number';

function isEntry(e: unknown): e is ChatEntry {
  if (!isObject(e) || !num(e.at)) return false;
  switch (e.kind) {
    case 'asked': case 'note': case 'reply': return str(e.text);
    case 'step': return str(e.id) && str(e.tool) && str(e.title) && str(e.detail);
    case 'result': return str(e.of) && str(e.text) && typeof e.failed === 'boolean' && num(e.images);
    default: return false;
  }
}

const UNREADABLE = 'Kage answered with something the app cannot read';

function trouble(status: number, body: unknown): Trouble | undefined {
  if (status === 401) return { kind: 'signed-out' };
  if (status === 503) return { kind: 'hub-down' };
  if (status !== 200) return { kind: 'failed', why: isObject(body) && str(body.refused) ? String(body.refused) : isObject(body) && str(body.error) ? String(body.error) : `Kage answered with an error (${status})` };
  return undefined;
}

const isCard = (c: unknown): c is AppCard =>
  isObject(c) && str(c.id) && str(c.key) && str(c.tool) && str(c.preview) && num(c.at) && typeof c.always === 'boolean';

export function readCards(status: number, body: unknown): CardsRead {
  const bad = trouble(status, body);
  if (bad) return bad;
  if (!isObject(body) || !Array.isArray(body.rows)) return { kind: 'failed', why: UNREADABLE };
  return { kind: 'cards', cards: body.rows.filter(isCard) };
}

const isNote = (n: unknown): n is Note => isObject(n) && num(n.at) && str(n.text);

export function readNotes(status: number, body: unknown): NotesRead {
  const bad = trouble(status, body);
  if (bad) return bad;
  if (!isObject(body) || !Array.isArray(body.rows)) return { kind: 'failed', why: UNREADABLE };
  return { kind: 'notes', notes: body.rows.filter(isNote) };
}

export const cardsIn = (cards: readonly AppCard[], chat: { key: string; opens?: string[] }) =>
  chat.key === MAIN_CHAT ? [...cards] : cards.filter(c => c.key === chat.key || chat.opens?.includes(c.key));

export function readChatPage(status: number, body: unknown): ChatRead {
  const bad = trouble(status, body);
  if (bad) return bad;
  if (!isObject(body) || !str(body.session) || !num(body.next) || !Array.isArray(body.entries)) return { kind: 'failed', why: UNREADABLE };
  return { kind: 'page', page: { session: String(body.session), next: Number(body.next), entries: body.entries.filter(isEntry) } };
}

async function bodyOf(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return null;
  }
}

async function reached<T>(go: () => Promise<T>, closed: T): Promise<T> {
  try {
    return await go();
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    return closed;
  }
}

export function fetchChatPage(key: string, after?: number): Promise<ChatRead> {
  const query = new URLSearchParams({ key, ...(after !== undefined && { after: String(after) }) });
  return reached(async () => {
    const res = await fetch(`/api/chat?${query}`, { credentials: 'same-origin', cache: 'no-store' });
    return readChatPage(res.status, await bodyOf(res));
  }, { kind: 'closed' });
}

export function fetchCards(): Promise<CardsRead> {
  return reached(async () => {
    const res = await fetch('/api/cards', { credentials: 'same-origin', cache: 'no-store' });
    return readCards(res.status, await bodyOf(res));
  }, { kind: 'closed' });
}

export function fetchNotes(): Promise<NotesRead> {
  return reached(async () => {
    const res = await fetch('/api/notes', { credentials: 'same-origin', cache: 'no-store' });
    return readNotes(res.status, await bodyOf(res));
  }, { kind: 'closed' });
}

export type ActResult = { ok: true; text?: string; key?: string } | { ok: false; why: string };

export function act(action: AppAction, fields: Record<string, string | boolean>): Promise<ActResult> {
  return reached(async () => {
    const res = await fetch(`/api/act/${action}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fields) });
    const body: unknown = await bodyOf(res);
    if (res.ok && isObject(body) && !str(body.refused)) return { ok: true, ...(str(body.text) && { text: String(body.text) }), ...(str(body.key) && { key: String(body.key) }) };
    const why = isObject(body) && str(body.refused) ? String(body.refused) : isObject(body) && str(body.error) ? String(body.error) : `Kage answered with an error (${res.status})`;
    return { ok: false, why };
  }, { ok: false, why: 'The app stopped. Run kage app in your terminal to open it again.' });
}
