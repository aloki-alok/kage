import { postJson } from './fetch.ts';
import { whyRefused } from './chat.ts';
import type { SideRow } from './sidebar.ts';

export type ManageVerb = 'rename' | 'pin' | 'unpin' | 'mute' | 'unmute' | 'archive' | 'restore' | 'delete';
export type ManageResult = { ok: true } | { ok: false; why: string; gone: boolean };

export function manageVerbs(row: SideRow, archived: boolean): ManageVerb[] {
  if (row.kind === 'kagelet') return [archived ? 'restore' : 'archive'];
  if (row.kind !== 'chat') return [];
  if (archived) return ['restore', 'delete'];
  return ['rename', row.pinned ? 'unpin' : 'pin', row.muted ? 'unmute' : 'mute', 'archive'];
}

export const manageAvailable = (status: number) => status !== 404;

export async function manage(row: SideRow, verb: ManageVerb, title?: string): Promise<ManageResult> {
  const got = row.kind === 'kagelet'
    ? await postJson('/api/act/kagelet', { name: row.key, action: verb })
    : await postJson('/api/act/thread', { key: row.key, action: verb, ...(title !== undefined && { title }) });
  if (got.status === 'closed') return { ok: false, why: 'Kage is not running on this Mac. Start it with kage start.', gone: false };
  if (got.status >= 200 && got.status < 300) return { ok: true };
  return { ok: false, why: whyRefused(got.status, got.body), gone: !manageAvailable(got.status) };
}
