import { postJson } from './fetch.ts';

export type FirstRunProfile = { name: string; home: 'app' | 'slack'; phone?: string; notifications: boolean };
export type FirstRunResult = { ok: true } | { ok: false; why: string };

const LATER = 'Saving arrives with the next update.';

async function write(path: string, fields: object): Promise<FirstRunResult> {
  const got = await postJson(path, fields);
  if (got.status === 'closed') return { ok: false, why: 'Kage is not running on this Mac. Start it with kage start.' };
  if (got.status >= 200 && got.status < 300) return { ok: true };
  return { ok: false, why: got.status === 404 ? LATER : `Something went wrong (${got.status}). Try again, or run kage logs to see why.` };
}

export const firstRun = {
  save: (profile: FirstRunProfile, preview: boolean): Promise<FirstRunResult> =>
    preview ? Promise.resolve({ ok: true }) : write('/api/settings', profile),
  connect: (connector: string, preview: boolean): Promise<FirstRunResult> =>
    preview ? Promise.resolve({ ok: true }) : write('/api/connect', { connector }),
};
