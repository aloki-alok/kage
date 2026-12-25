import type { MessageHit } from '../../src/core/app-contract.ts';
import { trouble, whyRefused, type ChatItem } from './chat.ts';
import { getJson, type Got } from './fetch.ts';
import { APP_GONE, HUB_DOWN, SIGNED_OUT } from './words.ts';

export type Hit = MessageHit & { id?: string; who?: string };
export type Found = { kind: 'found'; hits: Hit[]; more: boolean; partial: boolean } | { kind: 'failed'; why: string };
export type Spot = { kind: 'found'; key: string } | { kind: 'earlier' | 'wait' | 'missing' };
type Loaded = { session: string; walked?: string[]; from: number; prev?: string; entries: readonly { at: number }[] };

const isHit = (h: unknown): h is Hit => {
  const hit = h as Partial<Hit> | null;
  return typeof hit?.key === 'string' && typeof hit.session === 'string' && typeof hit.at === 'number' && typeof hit.text === 'string' && (hit.from === 'you' || hit.from === 'kage');
};

export function readFound(got: Got): Found {
  if (got.status === 'closed') return { kind: 'failed', why: APP_GONE };
  const bad = trouble(got.status, got.body);
  if (bad) return { kind: 'failed', why: bad.kind === 'failed' ? bad.why : bad.kind === 'hub-down' ? HUB_DOWN : SIGNED_OUT };
  const body = got.body as { hits?: unknown; more?: unknown; partial?: unknown; refused?: unknown } | null;
  if (!Array.isArray(body?.hits)) return { kind: 'failed', why: whyRefused(got.status, body) };
  return { kind: 'found', hits: body.hits.filter(isHit), more: body.more === true, partial: body.partial === true };
}

export const searchMessages = async (query: string, signal: AbortSignal): Promise<Found> => readFound(await getJson(`/api/search?q=${encodeURIComponent(query)}`, signal));

export function findMessage(items: readonly ChatItem[], log: Loaded | undefined, at: number, session: string): Spot {
  const newest = log?.entries.at(-1)?.at;
  if (!log || newest === undefined || at > newest) return { kind: 'wait' };
  const older = log.from > 0 || log.prev ? 'earlier' : 'missing';
  if (session !== log.session && !log.walked?.includes(session)) return { kind: older };
  const exact = items.find(i => (i.kind === 'asked' || i.kind === 'reply' || i.kind === 'note') && i.at === at);
  if (exact) return { kind: 'found', key: exact.key };
  if (at < log.entries[0]!.at) return { kind: older };
  const standing = items.findLast(i => 'at' in i && i.at <= at);
  return standing ? { kind: 'found', key: standing.key } : { kind: 'missing' };
}

export const foundFor = (answer: { of: string; found: Found } | undefined, asked: string) => (answer && answer.of === asked ? answer.found : undefined);
