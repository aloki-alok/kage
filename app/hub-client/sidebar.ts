import { MAIN_CHAT } from '../../src/core/app-contract.ts';
export type RowMark = 'needs' | 'work' | 'watch' | 'sched' | 'plug' | 'idle';
export type SideRow = { key: string; title: string; mark: RowMark; meta: string; opens?: string[]; link?: string };
export type ChatGroup = { title: 'Today' | 'This week' | 'Older'; rows: SideRow[] };
export type Sidebar = { pinned: SideRow; needs: SideRow[]; chats: ChatGroup[]; jobs: SideRow[]; kagelets: SideRow[]; connectors: SideRow[] };
export const MAIN_ROW: SideRow = { key: MAIN_CHAT, title: 'Kage', mark: 'idle', meta: '', opens: [MAIN_CHAT] };

type Fields = Record<string, unknown>;
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const SOURCES: Record<string, string> = { slack: 'Slack', whatsapp: 'WhatsApp', email: 'Email', voice: 'Voice', mac: 'Mac', github: 'GitHub', siri: 'Siri', sms: 'SMS', meeting: 'Meetings', browser: 'Browser' };
const CHAT_MARKS: Record<string, RowMark> = { asking: 'needs', working: 'work', starting: 'work', watching: 'watch' };

const isFields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
const rowsOf = (body: Fields, field: string) => (Array.isArray(body[field]) ? (body[field] as unknown[]).filter(isFields) : undefined);
const sourceOf = (name: string) => SOURCES[name] ?? name.charAt(0).toUpperCase() + name.slice(1);

export function ageLabel(at: number, now: number): string {
  const ago = now - at;
  if (ago < MIN) return 'now';
  if (ago < HOUR) return `${Math.floor(ago / MIN)}m`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)}h`;
  return new Date(at).toLocaleDateString('en-GB', ago < 7 * DAY ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
}

const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0);
const groupOf = (at: number, now: number): ChatGroup['title'] => (at >= startOfDay(now) ? 'Today' : now - at < 7 * DAY ? 'This week' : 'Older');

function chatGroups(rows: Fields[], now: number): ChatGroup[] {
  const chats = rows.flatMap(r => {
    const key = text(r.key), place = text(r.place), state = text(r.state), at = typeof r.lastSeen === 'number' ? r.lastSeen : 0;
    if (!key || !place || !state) return [];
    const source = sourceOf(text(r.connector) ?? 'slack');
    return [{ at, row: { key, title: place, mark: CHAT_MARKS[state] ?? 'idle', meta: at ? `${source} · ${ageLabel(at, now)}` : source, opens: [key] } }];
  }).sort((a, b) => b.at - a.at);
  const titles: ChatGroup['title'][] = ['Today', 'This week', 'Older'];
  return titles.map(title => ({ title, rows: chats.filter(c => groupOf(c.at, now) === title).map(c => c.row) })).filter(g => g.rows.length);
}

function needsRows(rows: Fields[], now: number): SideRow[] {
  return rows.flatMap(r => {
    const key = text(r.thread), title = text(r.what), at = Date.parse(text(r.when) ?? ''), link = text(r.link);
    return key && title && !Number.isNaN(at) ? [{ at, row: { key, title, mark: 'needs' as const, meta: ageLabel(at, now), opens: [key], ...(link && { link }) } }] : [];
  }).sort((a, b) => b.at - a.at).map(n => n.row);
}

function jobRows(rows: Fields[]): SideRow[] {
  return rows.flatMap((r): SideRow[] => {
    const key = text(r.id), title = text(r.prompt) ?? text(r.place), chat = text(r.key);
    if (!key || !title) return [];
    const opens = chat ? [chat.includes('#') ? chat : `${chat}#side-job-${key}`, chat] : [];
    if (r.paused === true) return [{ key, title, mark: 'idle', meta: 'paused', opens }];
    return [{ key, title, mark: r.trigger ? 'watch' : 'sched', meta: text(r.when) ?? '', opens }];
  });
}

function kageletRows(rows: Fields[], now: number): SideRow[] {
  return rows.flatMap((r): SideRow[] => {
    const key = text(r.name), state = text(r.state), chat = text(r.key);
    if (!key || !state) return [];
    const opens = chat ? [`${chat}#side-kagelet-${key}`] : [];
    if (state !== 'runs') return [{ key, title: key, mark: 'idle', meta: state, opens }];
    const needs = isFields(r.result) && typeof r.result.needs === 'string';
    const meta = typeof r.lastRun === 'number' ? ageLabel(r.lastRun, now) : '';
    return [{ key, title: key, mark: needs ? 'needs' : 'sched', meta, opens }];
  });
}

function connectorRows(rows: Fields[]): SideRow[] {
  return rows.flatMap(r => {
    const key = text(r.name), state = text(r.state);
    if (!key || !state) return [];
    return [{ key, title: sourceOf(key), mark: state === 'on' ? ('plug' as const) : ('idle' as const), meta: state === 'unset' ? 'set up' : state }];
  });
}

export function readSidebar(before: Sidebar, answer: unknown, now: number): Sidebar {
  if (!isFields(answer) || answer.error !== undefined) return before;
  const rows = rowsOf(answer, 'rows');
  switch (answer.type) {
    case 'threads': {
      if (!rows) return before;
      const main = rows.find(r => r.key === MAIN_CHAT);
      return { ...before, pinned: { ...MAIN_ROW, mark: CHAT_MARKS[text(main?.state) ?? ''] ?? 'idle' }, chats: chatGroups(rows.filter(r => r !== main), now) };
    }
    case 'waiting': return rows ? { ...before, needs: needsRows(rows, now) } : before;
    case 'connectors': return rows ? { ...before, connectors: connectorRows(rows) } : before;
    case 'jobs': {
      const jobs = rowsOf(answer, 'jobs'), kagelets = rowsOf(answer, 'kagelets');
      return jobs && kagelets ? { ...before, jobs: jobRows(jobs), kagelets: kageletRows(kagelets, now) } : before;
    }
    default: return before;
  }
}
