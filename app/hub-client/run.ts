import type { AppFix, AppProblem, AppReport, AppRun } from '../../src/core/app-contract.ts';
import { postJson } from './fetch.ts';
import { APP_GONE, SIGNED_OUT } from './words.ts';

export type { AppFix, AppProblem, AppReport, AppRun };

const COULD_NOT = 'Kage could not do that. Try again.';
const record = (x: unknown) => typeof x === 'object' && x !== null ? x as Record<string, unknown> : {};
const texts = (x: unknown) => Array.isArray(x) ? x.filter((l): l is string => typeof l === 'string') : [];
const failed = (summary: string): AppReport => ({ ok: false, summary, fine: [], problems: [] });

function fixOf(raw: unknown): AppFix | undefined {
  const { run, url, label } = record(raw);
  if (typeof run === 'string') return { run: run as AppRun };
  return typeof url === 'string' && url.startsWith('https://') && typeof label === 'string' ? { url, label } : undefined;
}

function problemOf(raw: unknown): AppProblem | undefined {
  const { say, tone, details, fix: asked } = record(raw), fix = fixOf(asked);
  if (typeof say !== 'string') return undefined;
  return { say, tone: tone === 'todo' ? 'todo' : 'bad', ...fix && { fix }, ...typeof details === 'string' && { details } };
}

export async function runKage(run: AppRun): Promise<AppReport> {
  const got = await postJson(`/api/run/${run}`, {});
  if (got.status === 'closed') return failed(APP_GONE);
  if (got.status === 401) return failed(SIGNED_OUT);
  const body = record(got.body);
  if (got.status !== 200 || typeof body.summary !== 'string') return failed(COULD_NOT);
  const problems = Array.isArray(body.problems) ? body.problems.map(problemOf).filter(p => p !== undefined) : [];
  return { ok: body.ok === true, summary: body.summary, fine: texts(body.fine), problems };
}
