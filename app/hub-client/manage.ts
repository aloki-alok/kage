import { postJson } from './fetch.ts';
import { whyRefused } from './chat.ts';
import type { SideRow } from './sidebar.ts';

export type ManageVerb = 'rename' | 'pin' | 'unpin' | 'mute' | 'unmute' | 'archive' | 'restore' | 'delete' | 'pause' | 'resume' | 'run';
export type ManageResult = { ok: true } | { ok: false; why: string; gone: boolean };

export function manageVerbs(row: SideRow, archived: boolean): ManageVerb[] {
  if (row.kind === 'job') return row.info?.kind === 'job' && row.info.paused ? ['resume'] : ['run', 'pause'];
  if (row.kind === 'kagelet') {
    if (archived) return ['restore'];
    const state = row.info?.kind === 'kagelet' ? row.info.state : 'runs';
    return state === 'paused' ? ['resume', 'archive'] : state === 'broken' ? ['archive'] : ['pause', 'archive'];
  }
  if (row.kind !== 'chat') return [];
  if (archived) return ['restore', 'delete'];
  return ['rename', row.pinned ? 'unpin' : 'pin', row.muted ? 'unmute' : 'mute', 'archive'];
}

export const manageAvailable = (status: number) => status !== 404;

export async function manage(row: SideRow, verb: ManageVerb, title?: string): Promise<ManageResult> {
  const got = row.kind === 'job'
    ? await postJson('/api/act/job', { id: row.key, action: verb })
    : row.kind === 'kagelet'
      ? await postJson('/api/act/kagelet', { name: row.key, action: verb })
      : await postJson('/api/act/thread', { key: row.key, action: verb, ...(title !== undefined && { title }) });
  if (got.status === 'closed') return { ok: false, why: 'Kage is not running on this Mac. Start it with kage start.', gone: false };
  if (got.status >= 200 && got.status < 300) return { ok: true };
  return { ok: false, why: whyRefused(got.status, got.body), gone: !manageAvailable(got.status) };
}
