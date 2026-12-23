import type { AppRun } from '../../src/core/app-contract.ts';
import { postJson } from './fetch.ts';
import { APP_GONE, SIGNED_OUT } from './words.ts';

export type { AppRun };
export type Ran = { ok: boolean; lines: string[] };

export async function runKage(run: AppRun): Promise<Ran> {
  const got = await postJson(`/api/run/${run}`, {});
  if (got.status === 'closed') return { ok: false, lines: [APP_GONE] };
  if (got.status === 401) return { ok: false, lines: [SIGNED_OUT] };
  const body = typeof got.body === 'object' && got.body !== null ? got.body as { ok?: unknown; lines?: unknown } : {};
  const lines = Array.isArray(body.lines) ? body.lines.filter((l): l is string => typeof l === 'string') : [];
  return { ok: got.status === 200 && body.ok === true, lines: lines.length ? lines : [got.status === 200 ? 'Done.' : 'Kage could not do that. Try again.'] };
}
