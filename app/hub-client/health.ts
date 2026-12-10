import type { AppQuestion } from '../../src/core/app-contract.ts';

export type Connector = { name: string; on: boolean };
type Via = 'sdk' | 'panes';
export type Runner =
  | { state: 'unknown' }
  | { state: 'unchecked'; via: Via }
  | { state: 'ready'; via: Via; at: number }
  | { state: 'failing'; via: Via; since: number; at: number; cause: string; fix: string; detail?: string };
export type Health =
  | { kind: 'ready'; connectors: Connector[]; runner: Runner }
  | { kind: 'signed-out' }
  | { kind: 'hub-down' }
  | { kind: 'closed' }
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
    return { state: 'failing', via, since: r.since, at: r.at, cause: r.cause, fix: r.fix, ...(text(r.detail) && { detail: r.detail }) };
  return { state: 'unknown' };
}

export function readHealth(status: number, body: unknown): Health {
  if (status === 401) return { kind: 'signed-out' };
  if (status === 503) return { kind: 'hub-down' };
  const answer = typeof body === 'object' && body !== null ? (body as { rows?: unknown; runner?: unknown }) : undefined;
  if (status !== 200 || !Array.isArray(answer?.rows)) return { kind: 'failed', status };
  return { kind: 'ready', connectors: answer.rows.filter(isConnector).map(({ name, on }) => ({ name, on })), runner: readRunner(answer.runner) };
}

const HEALTH: AppQuestion = 'health';

export async function fetchHealth(): Promise<Health> {
  try {
    const res = await fetch(`/api/${HEALTH}`, { credentials: 'same-origin', cache: 'no-store' });
    return readHealth(res.status, res.ok ? await res.json() : null);
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    return { kind: 'closed' };
  }
}

const SIGNED_OUT = /sign(ed)?[ -]?in|log(ged)?[ -]?in|not authenticated|unauthori[sz]ed/i;

export function claudeSignedOut(runner: Runner): boolean {
  return runner.state === 'failing' && SIGNED_OUT.test(`${runner.cause} ${runner.fix}`);
}
