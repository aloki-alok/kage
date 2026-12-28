import { isObject, num, PLUMBING, str, UNREADABLE, whyRefused } from './chat.ts';
import { getJson } from './fetch.ts';
import { emojify } from '../text/emoji.ts';
import { cadence, type ChatEntry } from '../../src/core/app-contract.ts';
import type { KageletBrief } from './sidebar.ts';

export function kageletLines(k: Pick<KageletBrief, 'state' | 'error' | 'cron' | 'after'>): { state: string; schedule?: string } {
  const schedule = k.after ? `Runs after ${k.after}` : k.cron ? `Runs ${cadence(k.cron)}` : undefined;
  const stopped = k.state === 'broken' ? `Broken: ${k.error ?? 'Kage cannot read its file'}` : k.state === 'paused' ? 'Paused' : undefined;
  if (!stopped) return { state: schedule ?? 'Runs on schedule' };
  return { state: stopped, ...(schedule && { schedule }) };
}

export type Link = { href: string; label: string };
export type ChatOutcome = { replies: number; files: string[]; links: Link[]; moreLinks: number; scheduled: number; failed: number; steps: number };

const EDITS = /^(Edit|MultiEdit|Write|NotebookEdit)$/;
const SCHEDULES = /^(schedule|kagelet)$/;
const MAKES_LINKS = /\bgh (pr|issue) create\b|\bgit push\b/;
const URL_IN_TEXT = /https?:\/\/[^\s<>|)"'`]+[^\s<>|)"'`.,;:]/g;
const GITHUB = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)/;
const LINKS_SHOWN = 8;

function linkOf(href: string): Link {
  const gh = GITHUB.exec(href);
  return { href, label: gh ? `${gh[1]}#${gh[3]}` : new URL(href).hostname };
}

export type LibraryRow = { key: string; name: string; at: number; ref?: string; picture: boolean; sub?: string };
export type LibraryGroup = { label: 'This week' | 'Older'; rows: LibraryRow[] };

const PIC_EXT = /\.(png|jpe?g|gif|webp)$/i;
const WEEK_MS = 7 * 24 * 3600_000;

export function libraryOf(entries: readonly ChatEntry[], now: number): LibraryGroup[] {
  const byKey = new Map<string, LibraryRow>();
  const put = (row: LibraryRow) => { const prev = byKey.get(row.key); if (!prev || row.at >= prev.at) byKey.set(row.key, row); };
  for (const e of entries) {
    if (e.kind === 'result') for (const ref of e.shots ?? []) put({ key: ref, name: ref.split('/').at(-1)!, at: e.at, ref, picture: true });
    if (e.kind === 'sent') put({ key: e.ref ?? `sent:${e.name}`, name: e.name, at: e.at, ...(e.ref && { ref: e.ref }), picture: PIC_EXT.test(e.name) });
    if (e.kind === 'asked' && e.files) for (const f of e.files) put({ key: f.ref ?? `file:${f.name}`, name: f.name, at: e.at, ...(f.ref && { ref: f.ref }), picture: f.type.startsWith('image/') || PIC_EXT.test(f.name) });
    if (e.kind === 'step' && EDITS.test(e.tool) && e.title) {
      const name = e.title.split('/').at(-1)!, dir = e.title.split('/').slice(0, -1).join('/');
      put({ key: `edit:${e.title}`, name, at: e.at, picture: PIC_EXT.test(name), ...(dir && { sub: dir }) });
    }
  }
  const rows = [...byKey.values()].sort((a, b) => b.at - a.at);
  const week = now - WEEK_MS;
  return [
    { label: 'This week' as const, rows: rows.filter(r => r.at >= week) },
    { label: 'Older' as const, rows: rows.filter(r => r.at < week) },
  ].filter(g => g.rows.length);
}

export function chatOutcome(entries: readonly ChatEntry[]): ChatOutcome {
  const files = new Set<string>(), hrefs = new Set<string>(), linking = new Set<string>(), plumbing = new Set<string>();
  let replies = 0, scheduled = 0, failed = 0, steps = 0;
  const cite = (text: string) => { for (const m of text.matchAll(URL_IN_TEXT)) hrefs.add(m[0]); };
  for (const e of entries) {
    if (e.kind === 'reply') { replies++; cite(e.text); }
    if (e.kind === 'step' && PLUMBING.has(e.tool)) plumbing.add(e.id);
    if (e.kind === 'step' && !PLUMBING.has(e.tool)) {
      steps++;
      if (EDITS.test(e.tool) && e.title) files.add(e.title);
      if (SCHEDULES.test(e.tool)) scheduled++;
      if (MAKES_LINKS.test(e.detail)) linking.add(e.id);
    }
    if (e.kind === 'result' && !plumbing.has(e.of)) {
      if (e.failed) failed++;
      if (linking.has(e.of)) cite(e.text);
    }
  }
  const all = [...hrefs].flatMap(h => {
    if (!URL.canParse(h)) return [];
    const host = new URL(h).hostname;
    return host === 'github.com' || host.endsWith('.slack.com') || host === 'slack.com' ? [linkOf(h)] : [];
  });
  return { replies, files: [...files], links: all.slice(0, LINKS_SHOWN), moreLinks: Math.max(0, all.length - LINKS_SHOWN), scheduled, failed, steps };
}

export type RunStatus = 'ok' | 'failed' | 'running' | 'paused for cost';
export type KageletRun = { at: number; usd: number; status: RunStatus; report: string };
export type KageletInfo = { name: string; job: string; objective?: string; runs: KageletRun[] };
export type InfoRead = { kind: 'info'; info: KageletInfo } | { kind: 'failed'; why: string } | { kind: 'closed' };
export type Spend = { today: number; turns: number; average?: number };

const STATUSES: readonly string[] = ['ok', 'failed', 'running', 'paused for cost'];
const isRun = (r: unknown): r is KageletRun =>
  isObject(r) && num(r.at) && num(r.usd) && str(r.report) && STATUSES.includes(String(r.status));

export function readKageletInfo(status: number, body: unknown): InfoRead {
  if (status !== 200) return { kind: 'failed', why: whyRefused(status, body) };
  if (!isObject(body) || !str(body.name) || !str(body.job) || !Array.isArray(body.runs)) return { kind: 'failed', why: UNREADABLE };
  const objective = str(body.objective) ? emojify(String(body.objective)) : undefined;
  return { kind: 'info', info: { name: String(body.name), job: String(body.job), ...(objective && { objective }), runs: body.runs.filter(isRun).map(r => ({ ...r, report: emojify(r.report) })) } };
}

export function readSpend(status: number, body: unknown): Spend | undefined {
  if (status !== 200 || !isObject(body) || !num(body.today) || !num(body.turns)) return undefined;
  return { today: Number(body.today), turns: Number(body.turns), ...(num(body.average) && { average: Number(body.average) }) };
}

export async function fetchKageletInfo(name: string): Promise<InfoRead> {
  const got = await getJson(`/api/kagelet?${new URLSearchParams({ name })}`);
  return got.status === 'closed' ? { kind: 'closed' } : readKageletInfo(got.status, got.body);
}

export async function fetchSpend(): Promise<Spend | undefined> {
  const got = await getJson('/api/spend');
  return got.status === 'closed' ? undefined : readSpend(got.status, got.body);
}

const SLACK_ID = /^[UW][A-Z0-9]{2,}$/;

export function readPeople(status: number, body: unknown): Record<string, string> | undefined {
  if (status !== 200 || !isObject(body) || !isObject(body.names)) return undefined;
  return Object.fromEntries(Object.entries(body.names).filter((e): e is [string, string] => SLACK_ID.test(e[0]) && typeof e[1] === 'string'));
}

export async function fetchPeople(): Promise<Record<string, string> | undefined> {
  const got = await getJson('/api/people');
  return got.status === 'closed' ? undefined : readPeople(got.status, got.body);
}

export function newerNames(before: Record<string, string>, next: Record<string, string> | undefined): Record<string, string> {
  const same = !next || (Object.keys(next).length === Object.keys(before).length && Object.entries(next).every(([id, name]) => before[id] === name));
  return same ? before : next;
}

export function askerName(who: string | undefined, nameOf: (id: string) => string | undefined): string | undefined {
  const name = (who && SLACK_ID.test(who) ? nameOf(who) : who)?.trim();
  return name || undefined;
}
