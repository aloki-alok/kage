import { postJson } from './fetch.ts';

export type Wrote<T extends object = object> = ({ ok: true } & T) | { ok: false; why: string };

export const SAVING_LATER = 'Saving arrives with the next update.';

export async function writeTo(path: string, fields: object): Promise<Wrote<{ body: unknown }>> {
  const got = await postJson(path, fields);
  if (got.status === 'closed') return { ok: false, why: 'Kage is not running on this Mac. Start it with kage start.' };
  if (got.status >= 200 && got.status < 300) return { ok: true, body: got.body };
  return { ok: false, why: got.status === 404 ? SAVING_LATER : `Something went wrong (${got.status}). Try again, or run kage logs to see why.` };
}
