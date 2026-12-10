import { plainSlack, titleOf } from './titles.ts';
import { MAIN_CHAT, type AppCard } from '../../src/core/app-contract.ts';
export type RowMark = 'needs' | 'work' | 'watch' | 'sched' | 'plug' | 'failed' | 'idle' | 'channel' | 'dm' | 'mac' | 'mail' | 'whatsapp' | 'call' | 'siri' | 'meet' | 'code' | 'pause';
export type RowKind = 'main' | 'chat' | 'needs' | 'job' | 'kagelet' | 'connector';
export type JobInfo = { kind: 'job'; id: string; place: string; when: string; next?: number; model?: string; trigger?: string; blocked: string[]; prompt: string; paused: boolean };
export type KageletBrief = {
  kind: 'kagelet'; name: string; state: string; error?: string; cron?: string; after?: string; tools: string[]; lastRun?: number; next?: number;
  costToday: number; avg7: number; summary?: string; needs?: string; why?: string; model?: string;
};
export type SideRow = { kind: RowKind; key: string; title: string; sub?: string; mark: RowMark; connector?: string; meta: string; opens?: string[]; info?: JobInfo | KageletBrief; pinned?: true; muted?: true; older?: true; waiting?: string };
export type ChatGroup = { title: 'Working' | 'Today' | 'This week' | 'Older'; rows: SideRow[] };
export type Sidebar = { pinned: SideRow; needs: SideRow[]; chats: ChatGroup[]; known: string[]; jobs: SideRow[]; kagelets: SideRow[]; connectors: SideRow[]; mine: string[]; archived: SideRow[] };
export const MAIN_ROW: SideRow = { kind: 'main', key: MAIN_CHAT, title: 'Kage', mark: 'idle', meta: '', opens: [MAIN_CHAT] };

type Fields = Record<string, unknown>;
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const SOURCES: Record<string, string> = { slack: 'Slack', whatsapp: 'WhatsApp', email: 'Email', voice: 'Voice', mac: 'Mac', github: 'GitHub', siri: 'Siri', sms: 'SMS', meeting: 'Meetings', browser: 'Browser' };
const CHAT_MARKS: Record<string, RowMark> = { asking: 'needs', working: 'work', starting: 'work', watching: 'watch' };

const isFields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
const rowsOf = (body: Fields, field: string) => (Array.isArray(body[field]) ? (body[field] as unknown[]).filter(isFields) : undefined);
export const sourceOf = (name: string) => SOURCES[name] ?? name.charAt(0).toUpperCase() + name.slice(1);

export function ageLabel(at: number, now: number): string {
  const ago = now - at;
  if (ago < MIN) return 'now';
  if (ago < HOUR) return `${Math.floor(ago / MIN)}m`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)}h`;
  return new Date(at).toLocaleDateString('en-GB', ago < 7 * DAY ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
}

const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0);
const groupOf = (at: number, now: number): ChatGroup['title'] => (at >= startOfDay(now) ? 'Today' : now - at < 7 * DAY ? 'This week' : 'Older');
const groupOfRow = (row: SideRow, at: number, now: number): ChatGroup['title'] => (row.mark === 'work' ? 'Working' : groupOf(at, now));

function chatGroups(rows: Fields[], now: number): ChatGroup[] {
  const chats = rows.filter(r => num(r.archived) === undefined).flatMap(r => {
    const key = text(r.key), place = text(r.place), state = text(r.state), at = typeof r.lastSeen === 'number' ? r.lastSeen : 0;
    if (!key || !place || !state || isLane(key)) return [];
    const connector = text(r.connector) ?? 'slack', topic = text(r.topic);
    const title = text(r.title) ?? titleOf(topic, place), named = title !== place;
    const echoes = plainSlack(topic ?? '').toLowerCase().startsWith(place.toLowerCase().replace(/…$/, ''));
    const sub = named && topic && !echoes ? (connector === 'slack' ? place : `${sourceOf(connector)} · ${place}`) : connector === 'slack' ? undefined : sourceOf(connector);
    const row: SideRow = { kind: 'chat', key, title, ...(sub && { sub }), mark: CHAT_MARKS[state] ?? glyphOf(connector, key, place), connector, meta: at ? ageLabel(at, now) : '', opens: [key], ...(r.pinned === true && { pinned: true as const }), ...(r.muted === true && { muted: true as const }) };
    return [{ at, row }];
  }).sort((a, b) => b.at - a.at);
  const titles: ChatGroup['title'][] = ['Working', 'Today', 'This week', 'Older'];
  return titles.map(title => ({ title, rows: chats.filter(c => groupOfRow(c.row, c.at, now) === title).map(c => (title === 'Older' ? { ...c.row, older: true as const } : c.row)) })).filter(g => g.rows.length);
}

function archivedChats(rows: Fields[], now: number): SideRow[] {
  return rows.flatMap(r => {
    const key = text(r.key), place = text(r.place), archived = num(r.archived);
    if (!key || !place || archived === undefined || isLane(key)) return [];
    return [{ kind: 'chat' as const, key, title: text(r.title) ?? titleOf(text(r.topic), place), mark: 'idle' as const, meta: ageLabel(archived, now), opens: [key] }];
  });
}

const isLane = (key: string) => key.includes('#side-');
const GLYPHS: Record<string, RowMark> = { mac: 'mac', email: 'mail', voice: 'call', siri: 'siri', sms: 'dm', whatsapp: 'whatsapp', meeting: 'meet', github: 'code' };
const glyphOf = (connector: string, key: string, place: string): RowMark => GLYPHS[connector] ?? (/^D[A-Z0-9]+:/.test(key) || /^(group )?DM\b/.test(place) ? 'dm' : 'channel');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const when = (v: unknown) => { const at = Date.parse(text(v) ?? ''); return Number.isNaN(at) ? undefined : at; };

function jobInfo(r: Fields, id: string, prompt: string, place: string): JobInfo {
  const next = when(r.next), model = text(r.model), trigger = text(r.trigger);
  return { kind: 'job', id, place, when: text(r.when) ?? '', ...(next !== undefined && { next }), ...(model && { model }), ...(trigger && { trigger }), blocked: strings(r.blocked), prompt, paused: r.paused === true };
}

function kageletBrief(r: Fields, name: string, state: string): KageletBrief {
  const result = isFields(r.result) ? r.result : {};
  const pick = { error: text(r.error), cron: text(r.cron), after: text(r.after), lastRun: num(r.lastRun), next: num(r.next), summary: text(result.summary), needs: text(result.needs), why: text(r.why), model: text(r.model) };
  const kept = Object.fromEntries(Object.entries(pick).filter(([, v]) => v !== undefined && v !== ''));
  return { kind: 'kagelet', name, state, tools: strings(r.tools), costToday: num(r.costToday) ?? 0, avg7: num(r.avg7) ?? 0, ...kept };
}
const NAME_MAX = 48;

export function jobName(prompt: string): string {
  const clause = prompt.replace(/\s*\([^)]*(?:\)|$)\s*/g, ' ').split(/[.:;]\s|[.:;]$/)[0]!.trim();
  if (clause.length <= NAME_MAX) return clause;
  const cut = clause.slice(0, NAME_MAX + 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,\s]+$/, '')}…`;
}

function needsRows(rows: Fields[], now: number): SideRow[] {
  return rows.flatMap(r => {
    const key = text(r.thread), title = text(r.what), at = Date.parse(text(r.when) ?? ''), place = text(r.place);
    if (!key || !title || Number.isNaN(at)) return [];
    return [{ at, row: { kind: 'needs' as const, key, title, ...(place && { sub: place }), mark: 'needs' as const, meta: ageLabel(at, now), opens: [key] } }];
  }).sort((a, b) => b.at - a.at).map(n => n.row).filter((row, i, all) => all.findIndex(r => rowId(r) === rowId(row)) === i);
}

function jobRows(rows: Fields[]): SideRow[] {
  return rows.flatMap((r): SideRow[] => {
    const key = text(r.id), prompt = text(r.prompt) ?? '', chat = text(r.key), place = text(r.place) ?? '';
    if (!key) return [];
    const opens = chat ? [chat.includes('#') ? chat : `${chat}#side-job-${key}`, chat] : [];
    const at = (what: string) => [what, place].filter(Boolean).join(' · ');
    const base = { kind: 'job' as const, key, title: jobName(prompt) || place || key, meta: '', opens, info: jobInfo(r, key, prompt, place) };
    if (r.paused === true) return [{ ...base, sub: at('paused'), mark: 'pause' }];
    return [{ ...base, sub: at(text(r.when) ?? ''), mark: r.trigger ? 'watch' : 'sched' }];
  });
}

function kageletRows(rows: Fields[], now: number): SideRow[] {
  return rows.flatMap((r): SideRow[] => {
    const key = text(r.name), state = text(r.state), chat = text(r.key);
    if (!key || !state) return [];
    const opens = chat ? [chat] : [], info = kageletBrief(r, key, state);
    if (state !== 'runs') return [{ kind: 'kagelet', key, title: key, mark: state === 'broken' ? 'failed' : 'pause', meta: state, opens, info }];
    const needs = isFields(r.result) && typeof r.result.needs === 'string';
    const meta = typeof r.lastRun === 'number' ? ageLabel(r.lastRun, now) : '';
    return [{ kind: 'kagelet', key, title: key, mark: needs ? 'needs' : 'sched', meta, opens, info }];
  });
}

function connectorRows(rows: Fields[]): SideRow[] {
  return rows.flatMap(r => {
    const key = text(r.name), state = text(r.state);
    if (!key || !state) return [];
    return [{ kind: 'connector' as const, key, title: sourceOf(key), connector: key, mark: state === 'on' ? ('plug' as const) : ('idle' as const), meta: state === 'unset' ? 'not set up' : state }];
  });
}

export function readSidebar(before: Sidebar, answer: unknown, now: number): Sidebar {
  if (!isFields(answer) || answer.error !== undefined) return before;
  const rows = rowsOf(answer, 'rows');
  switch (answer.type) {
    case 'threads': {
      if (!rows) return before;
      const main = rows.find(r => r.key === MAIN_CHAT);
      const known = rows.flatMap(r => text(r.key) ?? []).filter(k => k !== MAIN_CHAT);
      const others = rows.filter(r => r !== main);
      const mine = others.filter(r => r.connector === 'mac').flatMap(r => text(r.key) ?? []);
      const apart = before.archived.filter(r => r.kind === 'kagelet');
      return { ...before, pinned: { ...MAIN_ROW, mark: CHAT_MARKS[text(main?.state) ?? ''] ?? 'idle' }, chats: chatGroups(others, now), known, mine, archived: [...archivedChats(others, now), ...apart] };
    }
    case 'waiting': return rows ? { ...before, needs: needsRows(rows, now) } : before;
    case 'connectors': return rows ? { ...before, connectors: connectorRows(rows) } : before;
    case 'jobs': {
      const jobs = rowsOf(answer, 'jobs'), kagelets = rowsOf(answer, 'kagelets');
      if (!jobs || !kagelets) return before;
      const gone = kageletRows(rowsOf(answer, 'archivedKagelets') ?? [], now).map(r => ({ ...r, meta: 'archived' }));
      return { ...before, jobs: jobRows(jobs), kagelets: kageletRows(kagelets, now), archived: [...before.archived.filter(r => r.kind === 'chat'), ...gone] };
    }
    default: return before;
  }
}

export const rowId = (row: SideRow) => (row.kind === 'needs' ? `needs:${row.key}:${row.title}` : `${row.kind}:${row.key}`);
const MATCHES_SHOWN = 50;

export function matchRows(sidebar: Sidebar, query: string): SideRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (row: SideRow) => {
    const hay = `${row.title} ${row.sub ?? ''} ${row.waiting ?? ''} ${row.meta}`.toLowerCase();
    return words.every(w => hay.includes(w));
  };
  return [...sidebar.needs, ...sidebar.chats.flatMap(g => g.rows), ...sidebar.kagelets, ...sidebar.jobs].filter(hit).slice(0, MATCHES_SHOWN);
}

const SLACK_MESSAGE = /^[CDG][A-Z0-9]+:(\d+\.\d+)$/;

export function chatKeyOf(row: { key: string; opens?: string[] }, known: readonly string[]): string {
  const saved = row.opens?.find(k => known.includes(k));
  if (saved) return saved;
  const ts = SLACK_MESSAGE.exec(row.key)?.[1];
  return (ts && known.find(k => SLACK_MESSAGE.exec(k)?.[1] === ts)) || (row.opens?.[0] ?? row.key);
}

export type SidebarSections = { kage: SideRow[]; elsewhere: SideRow[]; kagelets: SideRow[]; archived: SideRow[] };

export function sidebarSections(sidebar: Sidebar): SidebarSections {
  const mine = new Set(sidebar.mine);
  const chats = sidebar.chats.flatMap(g => g.rows);
  const pinnedFirst = (rows: SideRow[]) => [...rows.filter(r => r.pinned), ...rows.filter(r => !r.pinned)];
  return {
    kage: [sidebar.pinned, ...pinnedFirst(chats.filter(r => mine.has(r.key)))],
    elsewhere: [...sidebar.needs, ...pinnedFirst(chats.filter(r => !mine.has(r.key)))],
    kagelets: sidebar.kagelets,
    archived: sidebar.archived,
  };
}

const ALWAYS_SHOWN: readonly RowMark[] = ['work', 'needs', 'failed'];

export function capRows(rows: SideRow[], limit: number, open: string | undefined): { shown: SideRow[]; hidden: number } {
  const stays = (row: SideRow) => row.pinned === true || ALWAYS_SHOWN.includes(row.mark) || rowId(row) === open;
  const room = Math.max(0, limit - rows.filter(stays).length);
  const recent = new Set(rows.filter(row => !stays(row) && !row.older).slice(0, room));
  const shown = rows.filter(row => stays(row) || recent.has(row));
  return { shown, hidden: rows.length - shown.length };
}

export const cardQuestion = (card: Pick<AppCard, 'tool'>) => (card.tool === 'Bash' ? 'Run this command?' : `Let Kage use ${card.tool}?`);

const DM_ASK = /^D[A-Z0-9]+:$/;
const holds = (row: SideRow, key: string) => row.key === key || (row.opens?.includes(key) ?? false) || (row.kind === 'main' && DM_ASK.test(key));

export function nextWaiting(queue: readonly SideRow[], current: SideRow | undefined): SideRow | undefined {
  const at = current ? queue.findIndex(r => rowId(r) === rowId(current)) : -1;
  return queue[(at + 1) % queue.length];
}

export const asksIn = (needs: readonly SideRow[], row: SideRow) => needs.filter(n => holds(row, n.key));

export function waitingSidebar(s: Sidebar, cards: readonly AppCard[]): { sidebar: Sidebar; queue: SideRow[] } {
  const waits = [
    ...[...cards].sort((a, b) => a.at - b.at).map(c => ({ key: c.key, question: cardQuestion(c) })),
    ...[...s.needs].reverse().map(n => ({ key: n.key, question: n.title })),
  ];
  const rows = [s.pinned, ...s.chats.flatMap(g => g.rows)];
  const home = (key: string) => rows.find(r => holds(r, key));
  const first = new Map<SideRow, string>();
  for (const w of waits) { const row = home(w.key); if (row && !first.has(row)) first.set(row, w.question); }
  const mark = (row: SideRow): SideRow => { const waiting = first.get(row); return waiting ? { ...row, waiting, mark: 'needs' } : row; };
  const loose = s.needs.filter((n, i) => !home(n.key) && s.needs.findIndex(m => m.key === n.key) === i).map(({ sub, ...n }) => ({ ...n, title: sub ?? 'Kage asked you', waiting: n.title, ...(SLACK_MESSAGE.test(n.key) && { connector: 'slack' }) }));
  const sidebar = { ...s, pinned: mark(s.pinned), chats: s.chats.map(g => ({ ...g, rows: g.rows.map(mark) })), needs: loose };
  const marked = new Map([sidebar.pinned, ...sidebar.chats.flatMap(g => g.rows)].map(r => [r.key, r]));
  const queue = [...new Set(waits.map(w => home(w.key)?.key ?? w.key))].flatMap(key => {
    const row = marked.get(key) ?? loose.find(n => n.key === key);
    return row ? [row] : [];
  });
  return { sidebar, queue };
}
