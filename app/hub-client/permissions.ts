import type { Permission } from '../../src/core/app-contract.ts';
import { trouble, whyRefused } from './chat.ts';
import { getJson, type Got } from './fetch.ts';
import { APP_GONE, HUB_DOWN, SIGNED_OUT } from './words.ts';

export type Permissions = { kind: 'rows'; rows: Permission[] } | { kind: 'failed'; why: string };

const isRow = (r: unknown): r is Permission => {
  const row = r as Partial<Permission> | null;
  return typeof row?.id === 'string' && typeof row.what === 'string' && typeof row.source === 'string';
};

function read(got: Got): Permissions {
  if (got.status === 'closed') return { kind: 'failed', why: APP_GONE };
  const bad = trouble(got.status, got.body);
  if (bad) return { kind: 'failed', why: bad.kind === 'failed' ? bad.why : bad.kind === 'hub-down' ? HUB_DOWN : SIGNED_OUT };
  const body = got.body as { rows?: unknown } | null;
  return Array.isArray(body?.rows) ? { kind: 'rows', rows: body.rows.filter(isRow) } : { kind: 'failed', why: whyRefused(got.status, body) };
}

export const fetchPermissions = async (): Promise<Permissions> => read(await getJson('/api/permissions'));
export function shortGrant(what: string, name?: string): string {
  if (/^(Can ask|Owns) /.test(what)) return `${name ?? 'Someone'} ${what[0]!.toLowerCase()}${what.slice(1)}`;
  if (name && what === 'Trusted teammate') return `${what}: ${name}`;
  return what.replace(/any built-in tool, the shell included,/, 'every built-in tool').replace(/ without asking$/, '');
}
