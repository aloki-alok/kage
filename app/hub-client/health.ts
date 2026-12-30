import { RESTART_WAIT_MS, type AppQuestion } from '../../src/core/app-contract.ts';
import { unreached } from './fetch.ts';
import { appWords } from './words.ts';

export type Connector = { name: string; on: boolean };
type Via = 'sdk' | 'panes';
export type Runner =
  | { state: 'unknown' }
  | { state: 'unchecked'; via: Via }
  | { state: 'ready'; via: Via; at: number }
  | { state: 'failing'; via: Via; since: number; at: number; cause: string; fix: string; detail?: string };
export type Health =
  | { kind: 'ready'; connectors: Connector[]; runner: Runner; pausedUntil?: number }
  | { kind: 'signed-out' }
  | { kind: 'hub-down' }
  | { kind: 'closed' }
  | { kind: 'stopped' }
  | { kind: 'failed'; status: number };

const isConnector = (row: unknown): row is Connector =>
  typeof row === 'object' && row !== null && typeof (row as Connector).name === 'string' && typeof (row as Connector).on === 'boolean';

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const text = (x: unknown): x is string => typeof x === 'string' && x.length > 0;

function readRunner(raw: unknown): Runner {
  if (typeof raw !== 'object' || raw === null) return { state: 'unknown' };
  const r = raw as Record<string, unknown>;
  if (r.via !== 'sdk' && r.via !== 'panes') return { state: 'unknown' };
  const via: Via = r.via;
  if (r.state === 'unchecked') return { state: 'unchecked', via };
  if (r.state === 'ready' && num(r.at)) return { state: 'ready', via, at: r.at };
  if (r.state === 'failing' && num(r.since) && num(r.at) && text(r.cause) && text(r.fix))
    return { state: 'failing', via, since: r.since, at: r.at, cause: r.cause, fix: appWords(r.fix), ...(text(r.detail) && { detail: r.detail }) };
  return { state: 'unknown' };
}

function readPause(raw: unknown): number | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { until, draining } = raw as Record<string, unknown>;
  return num(until) && draining !== true ? until : undefined;
}

export const isShut = (health: Health | undefined) => health?.kind === 'hub-down' || (health?.kind === 'failed' && health.status === 403);

export const nobodyBehind = (status: number) => status === 502 || status === 504;

export function readHealth(status: number, body: unknown): Health {
  if (status === 401) return { kind: 'signed-out' };
  if (status === 503) return { kind: 'hub-down' };
  if (nobodyBehind(status)) return { kind: 'stopped' };
  const answer = typeof body === 'object' && body !== null ? (body as { rows?: unknown; runner?: unknown; paused?: unknown }) : undefined;
  if (status !== 200 || !Array.isArray(answer?.rows)) return { kind: 'failed', status };
  const pausedUntil = readPause(answer.paused);
  return { kind: 'ready', connectors: answer.rows.filter(isConnector).map(({ name, on }) => ({ name, on })), runner: readRunner(answer.runner), ...(pausedUntil !== undefined && { pausedUntil }) };
}

const HEALTH: AppQuestion = 'health';
const ANSWER_MS = RESTART_WAIT_MS + 5_000;

export function latestAnswer<T>(ask: () => Promise<T>, heard: (got: T) => void) {
  let asked = 0, last = 0;
  return async () => {
    const mine = ++asked;
    const got = await ask();
    if (mine < last) return;
    last = mine;
    heard(got);
  };
}

export async function fetchHealth(): Promise<Health> {
  try {
    const res = await fetch(`/api/${HEALTH}`, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(ANSWER_MS) });
    return readHealth(res.status, res.ok ? await res.json() : null);
  } catch (e) {
    if (!unreached(e)) throw e;
    return { kind: 'closed' };
  }
}
