import { postJson } from './fetch.ts';
import { APP_GONE, NOT_RUNNING, NO_ANSWER, SIGNED_OUT, appWords, unanswered, wentWrong } from './words.ts';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export type Wrote<T extends object = object> = ({ ok: true } & T) | { ok: false; why: string };

export const SAVING_LATER = 'Saving arrives with the next update.';

export async function writeTo(path: string, fields: object): Promise<Wrote<{ body: unknown }>> {
  const got = await postJson(path, fields);
  if (got.status === 'closed') return { ok: false, why: APP_GONE };
  if (unanswered(got.status, got.body)) return { ok: false, why: NO_ANSWER };
  if (got.status >= 200 && got.status < 300) return { ok: true, body: got.body };
  const refused = isObject(got.body) && typeof got.body.refused === 'string' ? appWords(got.body.refused) : undefined;
  return { ok: false, why: refused ?? (got.status === 404 ? SAVING_LATER : got.status === 503 ? NOT_RUNNING : got.status === 401 ? SIGNED_OUT : wentWrong(got.status)) };
}
