import type { AppQuestion } from '../../src/core/app-contract.ts';

export type Connector = { name: string; on: boolean };
export type Health =
  | { kind: 'ready'; connectors: Connector[] }
  | { kind: 'signed-out' }
  | { kind: 'hub-down' }
  | { kind: 'closed' }
  | { kind: 'failed'; status: number };

const isConnector = (row: unknown): row is Connector =>
  typeof row === 'object' && row !== null && typeof (row as Connector).name === 'string' && typeof (row as Connector).on === 'boolean';

export function readHealth(status: number, body: unknown): Health {
  if (status === 401) return { kind: 'signed-out' };
  if (status === 503) return { kind: 'hub-down' };
  const rows = typeof body === 'object' && body !== null ? (body as { rows?: unknown }).rows : undefined;
  if (status !== 200 || !Array.isArray(rows)) return { kind: 'failed', status };
  return { kind: 'ready', connectors: rows.filter(isConnector).map(({ name, on }) => ({ name, on })) };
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
