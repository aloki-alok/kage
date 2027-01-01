import { plain, plainSlack, titled, clip, emojify, MAIN_CHAT, readBrief, type AppCard, type AskBrief } from '../../src/core/app-contract.ts';
import { ageLabel } from './age-label.ts';
import { handledRows, type HandledRow } from './handled.ts';
export type RowMark = 'needs' | 'work' | 'watch' | 'sched' | 'plug' | 'failed' | 'idle' | 'channel' | 'dm' | 'mac' | 'mail' | 'whatsapp' | 'call' | 'siri' | 'meet' | 'code' | 'pause' | 'queued' | 'held';
export type RowKind = 'main' | 'chat' | 'needs' | 'job' | 'kagelet' | 'connector';
export type JobInfo = { kind: 'job'; id: string; place: string; when: string; next?: number; model?: string; trigger?: string; blocked: string[]; prompt: string; paused: boolean; lastOk?: number; lastBad?: number; lastMissed?: number };
export type KageletBrief = {
  kind: 'kagelet'; name: string; state: string; error?: string; cron?: string; after?: string; tools: string[]; lastRun?: number; next?: number;
  costToday: number; avg7: number; summary?: string; needs?: string; why?: string; model?: string; reported?: number;
};
export type SideRow = { kind: RowKind; key: string; title: string; sub?: string; place?: string; mark: RowMark; connector?: string; meta: string; typed?: string; what?: string; alertQuestion?: string; opens?: string[]; info?: JobInfo | KageletBrief; pinned?: true; muted?: true; older?: true; draft?: string; like?: string; link?: string; at?: number; preview?: string; replyAt?: number; options?: string[]; brief?: AskBrief };
export type ChatGroup = { title: string; rows: SideRow[] };
export type Sidebar = { pinned: SideRow; needs: SideRow[]; handled: HandledRow[]; chats: ChatGroup[]; known: string[]; jobs: SideRow[]; kagelets: SideRow[]; connectors: SideRow[]; archived: SideRow[] };
export const nothingListed = (s: Sidebar) => ![s.needs, s.chats, s.jobs, s.kagelets].some(rows => rows.length);
export const MAIN_ROW: SideRow = { kind: 'main', key: MAIN_CHAT, title: 'Kage', mark: 'idle', meta: '', opens: [MAIN_CHAT] };

type Fields = Record<string, unknown>;
const DAY = 24 * 3_600_000;
const SOURCES: Record<string, string> = { slack: 'Slack', whatsapp: 'WhatsApp', email: 'Email', voice: 'Voice', mac: 'Mac', github: 'GitHub', siri: 'Siri', sms: 'SMS', meeting: 'Meetings', browser: 'Browser' };
const CHAT_MARKS: Record<string, RowMark> = { asking: 'needs', working: 'work', starting: 'work', watching: 'watch', queued: 'queued', held: 'held' };
const LIVE_LABEL: Partial<Record<string, string>> = { queued: 'queued', held: 'in terminal' };

const isFields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
const rowsOf = (body: Fields, field: string) => (Array.isArray(body[field]) ? (body[field] as unknown[]).filter(isFields) : undefined);
export const sourceOf = (name: string) => SOURCES[name] ?? name.charAt(0).toUpperCase() + name.slice(1);

const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0);
const groupOf = (at: number, now: number): ChatGroup['title'] => (at >= startOfDay(now) ? 'Today' : now - at < 7 * DAY ? 'This week' : 'Older');
const groupOfRow = (row: SideRow, at: number, now: number): ChatGroup['title'] => (row.mark === 'work' || row.mark === 'queued' || row.mark === 'held' ? 'Working' : groupOf(at, now));

function chatGroups(rows: Fields[], now: number): ChatGroup[] {
  const chats = rows.filter(r => num(r.archived) === undefined).flatMap(r => {
    const key = text(r.key), place = plainSlack(text(r.place) ?? ''), state = text(r.state);
    const at = typeof r.ageMs === 'number' ? now - r.ageMs : typeof r.lastSeen === 'number' ? r.lastSeen : 0;
    if (!key || !place || !state || isLane(key)) return [];
    const connector = text(r.connector) ?? 'slack', topic = text(r.topic);
    const { title, typed } = titled(text(r.title), topic, place), named = title !== place;
    const said = plainSlack(topic ?? '').trim().toLowerCase(), where = place.toLowerCase().replace(/…$/, '');
    const echoes = said.startsWith(where) || (connector === 'mac' && said !== '' && where.startsWith(said));
    const sub = named && topic && !echoes ? (connector === 'slack' ? place : `${sourceOf(connector)} · ${place}`) : connector === 'slack' ? undefined : sourceOf(connector);
    const live = LIVE_LABEL[state];
    const preview = plain(r.preview);
    const mark = CHAT_MARKS[state] ?? (r.failed === true ? 'failed' as const : glyphOf(connector, key, place));
    const row: SideRow = { kind: 'chat', key, title, ...(typed && { typed }), ...(sub && { sub }), place, mark, connector, meta: live ?? (at ? ageLabel(at, now) : ''), opens: [key], at, ...(preview && { preview }), ...(num(r.replyAt) !== undefined && { replyAt: num(r.replyAt) }), ...(r.pinned === true && { pinned: true as const }), ...(r.muted === true && { muted: true as const }) };
    return [{ at, row }];
  }).sort((a, b) => b.at - a.at);
  const titles: ChatGroup['title'][] = ['Working', 'Today', 'This week', 'Older'];
  return titles.map(title => ({ title, rows: chats.filter(c => groupOfRow(c.row, c.at, now) === title).map(c => (title === 'Older' ? { ...c.row, older: true as const } : c.row)) })).filter(g => g.rows.length);
}

function archivedChats(rows: Fields[], now: number): SideRow[] {
  return rows.flatMap(r => {
    const key = text(r.key), place = plainSlack(text(r.place) ?? ''), archived = num(r.archived);
    if (!key || !place || archived === undefined || isLane(key)) return [];
    return [{ kind: 'chat' as const, key, ...titled(text(r.title), text(r.topic), place), place, mark: 'idle' as const, meta: ageLabel(archived, now), opens: [key] }];
  });
}

const isLane = (key: string) => key.includes('#side-');
const GLYPHS: Record<string, RowMark> = { mac: 'mac', email: 'mail', voice: 'call', siri: 'siri', sms: 'dm', whatsapp: 'whatsapp', meeting: 'meet', github: 'code' };
const glyphOf = (connector: string, key: string, place: string): RowMark => GLYPHS[connector] ?? (/^D[A-Z0-9]+:/.test(key) || /^(group )?DM\b/.test(place) ? 'dm' : 'channel');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const when = (v: unknown) => { const at = Date.parse(text(v) ?? ''); return Number.isNaN(at) ? undefined : at; };

function jobInfo(r: Fields, id: string, prompt: string, place: string): JobInfo {
  const next = when(r.next), model = text(r.model), trigger = text(r.trigger), lastOk = when(r.lastSuccess), lastBad = when(r.lastFailure), lastMissed = when(r.lastMissed);
  return { kind: 'job', id, place, when: text(r.when) ?? '', ...(next !== undefined && { next }), ...(model && { model }), ...(trigger && { trigger }), blocked: strings(r.blocked), prompt, paused: r.paused === true, ...(lastOk !== undefined && { lastOk }), ...(lastBad !== undefined && { lastBad }), ...(lastMissed !== undefined && { lastMissed }) };
}

function kageletBrief(r: Fields, name: string, state: string): KageletBrief {
  const result = isFields(r.result) ? r.result : {};
  const pick = { error: text(r.error), cron: text(r.cron), after: text(r.after), lastRun: num(r.lastRun), next: num(r.next), summary: plain(result.summary), needs: plain(result.needs), why: plain(r.why), model: text(r.model), reported: num(result.at) };
  const kept = Object.fromEntries(Object.entries(pick).filter(([, v]) => v !== undefined && v !== ''));
  return { kind: 'kagelet', name, state, tools: strings(r.tools), costToday: num(r.costToday) ?? 0, avg7: num(r.avg7) ?? 0, ...kept };
}
const NAME_MAX = 48;

export function jobName(prompt: string): string {
  const clause = plainSlack(prompt).replace(/\s*\([^)]*(?:\)|$)\s*/g, ' ').split(/(?<!:[a-z0-9_+-]+)[.:;]\s|[.:;]$/)[0]!.trim();
  if (clause.length <= NAME_MAX) return clause;
  const cut = clause.slice(0, NAME_MAX + 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,\s]+$/, '')}…`;
}

function needsRows(rows: Fields[], now: number): SideRow[] {
  return rows.flatMap(r => {
    const key = text(r.thread), what = text(r.what), alertQuestion = text(r.alertQuestion), at = Date.parse(text(r.when) ?? ''), place = plain(r.place);
    if (!key || !what || Number.isNaN(at)) return [];
    const title = plainSlack(what).replace(/ \(job [0-9a-f]{8}\)$/, ''), draft = emojify(text(r.draft) ?? ''), like = emojify(text(r.like) ?? ''), link = text(r.link);
    const offered = Array.isArray(r.options) ? strings(r.options).filter(Boolean).map(emojify) : [];
    const options = offered.length >= 2 && offered.length <= 4 ? offered : undefined, brief = readBrief(r.brief);
    return [{ at, row: { kind: 'needs' as const, key, title, ...(title !== what && { what }), ...alertQuestion && { alertQuestion }, ...(place && { sub: place, place }), mark: 'needs' as const, meta: ageLabel(at, now), opens: [key], at, ...draft && { draft }, ...draft && like && { like }, ...link && { link }, ...options && { options }, ...brief && { brief } } }];
  }).sort((a, b) => b.at - a.at).map(n => n.row).filter((row, i, all) => all.findIndex(r => rowId(r) === rowId(row)) === i);
}

function jobRows(rows: Fields[]): SideRow[] {
  return rows.flatMap((r): SideRow[] => {
    const key = text(r.id), prompt = text(r.prompt) ?? '', chat = text(r.key), place = plainSlack(text(r.place) ?? '');
    if (!key) return [];
    const opens = chat ? [chat.includes('#') ? chat : `${chat}#side-job-${key}`, chat] : [];
    const issue = isFields(r.issue) && text(r.issue.message), info = jobInfo(r, key, emojify(prompt), place);
    const mark = info.paused ? 'pause' : issue ? 'failed' : r.running === true ? 'work' : r.trigger ? 'watch' : 'sched';
    if (issue && !info.paused) info.when = issue;
    const sub = [info.paused ? 'paused' : info.when, place].filter(Boolean).join(' · ');
    return [{ kind: 'job', key, title: jobName(prompt) || place || key, meta: '', opens, info, mark, sub }];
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
    return [{ kind: 'kagelet', key, title: key, mark: needs ? 'needs' : r.running === true ? 'work' : 'sched', meta, opens, info }];
  });
}

function connectorRows(rows: Fields[]): SideRow[] {
  return rows.flatMap(r => {
    const key = text(r.name), state = text(r.state);
    if (!key || !state) return [];
    return [{ kind: 'connector' as const, key, title: sourceOf(key), connector: key, mark: state === 'on' ? ('plug' as const) : ('idle' as const), meta: state === 'unset' ? 'not set up' : state === 'waiting' ? 'not live yet' : state }];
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
      const apart = before.archived.filter(r => r.kind === 'kagelet');
      return { ...before, pinned: { ...MAIN_ROW, ...(num(main?.replyAt) !== undefined && { replyAt: num(main?.replyAt) }), ...(plain(main?.preview) && { preview: plain(main?.preview) }), ...(main?.muted === true && { muted: true as const }), mark: CHAT_MARKS[text(main?.state) ?? ''] ?? (main?.failed === true ? 'failed' : 'idle') }, chats: chatGroups(others, now), known, archived: [...archivedChats(others, now), ...apart] };
    }
    case 'waiting': return rows ? { ...before, needs: needsRows(rows, now), handled: handledRows(rowsOf(answer, 'handled') ?? []) } : before;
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

export function seenMark(atEnd: boolean, firstLoad: boolean, maxAt: number, floor: number): number | undefined {
  if (!atEnd && !firstLoad) return undefined;
  const mark = Math.max(maxAt, floor);
  return mark > 0 ? mark : undefined;
}

export const rowId = (row: SideRow) => (row.kind === 'needs' ? `needs:${row.key}:${row.what ?? row.title}` : `${row.kind}:${row.key}`);
const MATCHES_SHOWN = 50;

export function matchRows(sidebar: Sidebar, query: string): SideRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (row: SideRow) => {
    const hay = `${row.title} ${row.sub ?? ''} ${row.meta}`.toLowerCase();
    return words.every(w => hay.includes(w));
  };
  const archived = sidebar.archived.filter(r => r.kind === 'chat').map(r => ({ ...r, sub: r.sub ? `${r.sub} · Archived` : 'Archived' }));
  const main = { ...sidebar.pinned, sub: 'Main chat' };
  const all = [main, ...sidebar.needs, ...sidebar.chats.flatMap(g => g.rows), ...archived, ...sidebar.kagelets, ...sidebar.jobs, ...sidebar.connectors].filter(hit);
  return all.filter((row, i, rows) => rows.findIndex(r => rowId(r) === rowId(row)) === i).slice(0, MATCHES_SHOWN);
}

const SLACK_MESSAGE = /^[CDG][A-Z0-9]+:(\d+\.\d+)$/;

export function chatKeyOf(row: { key: string; opens?: string[] }, known: readonly string[]): string {
  const saved = row.opens?.find(k => known.includes(k));
  if (saved) return saved;
  const ts = SLACK_MESSAGE.exec(row.key)?.[1];
  const sameTs = ts ? known.filter(k => SLACK_MESSAGE.exec(k)?.[1] === ts) : [];
  return sameTs.find(k => k[0] === row.key[0]) ?? sameTs[0] ?? (row.opens?.[0] ?? row.key);
}

export type SidebarSections = { elsewhere: SideRow[]; kagelets: SideRow[]; archived: SideRow[] };

export function sidebarSections(sidebar: Sidebar): SidebarSections {
  const chats = sidebar.chats.flatMap(g => g.rows);
  const pinnedFirst = (rows: SideRow[]) => [...rows.filter(r => r.pinned), ...rows.filter(r => !r.pinned)];
  return {
    elsewhere: [...sidebar.needs, ...pinnedFirst(chats)],
    kagelets: sidebar.kagelets,
    archived: sidebar.archived,
  };
}

const ALWAYS_SHOWN: readonly RowMark[] = ['work', 'needs', 'failed', 'queued', 'held'];

export function capRows(rows: SideRow[], limit: number, open: string | undefined): { shown: SideRow[]; hidden: number } {
  const stays = (row: SideRow) => row.pinned === true || ALWAYS_SHOWN.includes(row.mark) || rowId(row) === open;
  const room = Math.max(0, limit - rows.filter(stays).length);
  const recent = new Set(rows.filter(row => !stays(row) && !row.older).slice(0, room));
  const shown = rows.filter(row => stays(row) || recent.has(row));
  return { shown, hidden: rows.length - shown.length };
}

type Asked = Pick<AppCard, 'tool' | 'title'> & { preview?: string };
export const isCommand = (card: Asked) => card.tool === 'Bash' && Boolean(card.title) && (card.preview ?? '').trim().startsWith(card.title);
export const cardQuestion = (card: Asked) => (isCommand(card) ? card.title : emojify(card.title)) || (card.tool === 'Bash' ? 'Run this command?' : `Let Kage use ${card.tool}?`);

const DM_ASK = /^D[A-Z0-9]+:$/;
const holds = (row: SideRow, key: string) => row.key === key || (row.opens?.includes(key) ?? false) || (row.kind === 'main' && DM_ASK.test(key));

export const asksIn = (needs: readonly SideRow[], row: SideRow) => needs.filter(n => holds(row, n.key));

export type Wait = { id: string; kind: 'question' | 'card'; key: string; headline: string; place?: string; at: number; draft?: string; like?: string; link?: string; options?: string[]; brief?: AskBrief; card?: AppCard; need?: SideRow; row?: SideRow };

export function waitsOf(s: Sidebar, needs: readonly SideRow[], cards: readonly AppCard[]): Wait[] {
  const rows = [s.pinned, ...s.chats.flatMap(g => g.rows), ...s.jobs, ...s.kagelets];
  const home = (key: string) => rows.find(r => holds(r, key));
  const questions: Wait[] = needs.map(n => ({ id: `q:${n.key}:${n.at ?? 0}:${n.what ?? n.title}`, kind: 'question', key: n.key, headline: n.title, ...(n.place ?? n.sub) && { place: n.place ?? n.sub }, at: n.at ?? 0, ...n.draft && { draft: n.draft }, ...n.like && { like: n.like }, ...n.link && { link: n.link }, ...n.options && { options: n.options }, ...n.brief && { brief: n.brief }, need: n, ...home(n.key) && { row: home(n.key) } }));
  const approvals: Wait[] = cards.map(c => ({ id: `c:${c.id}`, kind: 'card', key: c.key, headline: cardQuestion(c), ...c.place && { place: c.place }, at: c.at, card: c, ...home(c.key) && { row: home(c.key) } }));
  return [...questions, ...approvals].sort((a, b) => a.at - b.at);
}

export const waitTargetId = (w: Wait) => (w.row ? rowId(w.row) : w.need ? rowId(w.need) : w.key);
export const waitRow = (w: Wait | undefined): SideRow | undefined => w?.row ?? w?.need;
export function nextWait(waits: readonly Wait[], currentId?: string): Wait | undefined {
  return waits.find(w => waitTargetId(w) !== currentId) ?? waits[0];
}

const SOURCE_TITLES = ['Slack', 'WhatsApp', 'Email', 'Voice', 'Mac', 'Automations'];
const BY_CONNECTOR: Record<string, string> = { slack: 'Slack', whatsapp: 'WhatsApp', email: 'Email', voice: 'Voice', mac: 'Mac' };

function sourceGroupsOf(threads: SideRow[]): ChatGroup[] {
  const titleOf = (r: SideRow): string => r.kind === 'job' || r.kind === 'kagelet' ? 'Automations' : BY_CONNECTOR[r.connector ?? 'slack'] ?? sourceOf(r.connector ?? 'slack');
  const bySource = new Map<string, SideRow[]>();
  for (const r of threads) bySource.set(titleOf(r), [...bySource.get(titleOf(r)) ?? [], r]);
  return [...SOURCE_TITLES.filter(t => bySource.has(t)), ...[...bySource.keys()].filter(t => !SOURCE_TITLES.includes(t)).sort()]
    .map(title => ({ title, rows: bySource.get(title)! }));
}

export function waitingSidebar(s: Sidebar, cards: readonly AppCard[], now: number = Date.now()): Sidebar {
  const rows = [s.pinned, ...s.chats.flatMap(g => g.rows), ...s.jobs, ...s.kagelets];
  const home = (key: string) => rows.find(r => holds(r, key));
  type Head = { key: string; headline: string; place?: string; at: number; kind: string };
  const heads: Head[] = [
    ...s.needs.map(n => ({ key: n.key, headline: n.title, place: n.place ?? n.sub, at: n.at ?? 0, kind: 'question' })),
    ...cards.map(c => ({ key: c.key, headline: cardQuestion(c), place: c.place, at: c.at, kind: 'permission' })),
  ];
  const byRow = new Map<SideRow, Head[]>();
  for (const h of heads) { const row = home(h.key); if (row) byRow.set(row, [...byRow.get(row) ?? [], h]); }
  const waitedRow = (row: SideRow, list: Head[]): SideRow => {
    if (row.kind === 'main') return { ...row, mark: 'needs' };
    const newest = [...list].sort((a, b) => b.at - a.at)[0]!;
    const place = row.place ?? newest.place ?? row.sub;
    const parts = [place, newest.kind, newest.at ? ageLabel(newest.at, now) : '', ...(list.length > 1 ? [`${list.length} waiting`] : [])].filter(Boolean);
    return { ...row, mark: 'needs', title: newest.headline, ...(parts.length && { sub: parts.join(' · ') }) };
  };
  const markOnly = (row: SideRow): SideRow => (byRow.has(row) ? waitedRow(row, byRow.get(row)!) : row);
  const busy = (r: SideRow) => r.mark === 'work' || r.mark === 'queued' || r.mark === 'held';
  const waiting: { row: SideRow; at: number }[] = [];
  const threads: SideRow[] = [];
  for (const g of s.chats) for (const row of g.rows) {
    const list = byRow.get(row);
    if (list) waiting.push({ row: waitedRow(row, list), at: Math.min(...list.map(h => h.at)) });
    else threads.push(busy(row) ? { ...row, sub: undefined } : { ...row, ...(row.preview && { sub: clip(row.preview, 56) }) });
  }
  for (const row of [...s.jobs, ...s.kagelets]) {
    const list = byRow.get(row);
    if (list) waiting.push({ row: waitedRow(row, list), at: Math.min(...list.map(h => h.at)) });
    else {
      const summary = row.info?.kind === 'kagelet' ? row.info.summary : undefined;
      const at = row.mark === 'work' ? now : row.info?.kind === 'kagelet' ? row.info.lastRun ?? 0 : 0;
      threads.push({ ...row, at, ...(busy(row) ? { sub: undefined } : summary && { sub: summary }) });
    }
  }
  const loose = s.needs.filter((n, i, all) => !home(n.key) && all.findIndex(m => m.key === n.key) === i);
  for (const n of loose) {
    const place = n.place ?? n.sub;
    waiting.push({ row: { ...n, sub: [place, 'question', n.meta].filter(Boolean).join(' · '), ...(SLACK_MESSAGE.test(n.key) && { connector: 'slack' }) }, at: n.at ?? 0 });
  }
  waiting.sort((a, b) => a.at - b.at);
  threads.sort((a, b) => Number(busy(b)) - Number(busy(a)) || (b.at ?? 0) - (a.at ?? 0));
  const groups: ChatGroup[] = [
    ...(waiting.length ? [{ title: 'Waiting', rows: waiting.map(w => w.row) }] : []),
    ...sourceGroupsOf(threads),
  ];
  return {
    ...s,
    pinned: markOnly(s.pinned),
    chats: groups,
    jobs: s.jobs.map(markOnly),
    kagelets: s.kagelets.map(markOnly),
    needs: loose.map(n => ({ ...n, sub: n.place ?? n.sub, ...(SLACK_MESSAGE.test(n.key) && { connector: 'slack' }) })),
  };
}

export const rowWithKey = (sidebar: Sidebar, key: string) => [sidebar.pinned, ...sidebar.chats.flatMap(g => g.rows), ...sidebar.jobs, ...sidebar.kagelets, ...sidebar.archived].find(r => r.key === key || r.opens?.includes(key));
