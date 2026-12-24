import type { PhoneVerb, PhoneView } from '../../src/core/app-contract.ts';
import { getJson } from './fetch.ts';
import { writeTo, type Wrote } from './write.ts';
import { APP_GONE, SIGNED_OUT, wentWrong } from './words.ts';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const isView = (v: unknown): v is PhoneView => isObject(v) && typeof v.on === 'boolean' && typeof v.wanted === 'boolean' && Array.isArray(v.phones) && isObject(v.pairing) && Array.isArray(v.pairing.waiting);

const UNREAD = 'Kage did not say how your phones are.';

export async function lookAtPhones(): Promise<Wrote<{ view: PhoneView }>> {
  const got = await getJson('/api/phone');
  if (got.status === 'closed') return { ok: false, why: APP_GONE };
  if (got.status === 401) return { ok: false, why: SIGNED_OUT };
  if (got.status !== 200) return { ok: false, why: wentWrong(got.status) };
  return isView(got.body) ? { ok: true, view: got.body } : { ok: false, why: UNREAD };
}

export async function changePhones(verb: PhoneVerb, fields: object = {}): Promise<Wrote<{ view: PhoneView }>> {
  const wrote = await writeTo(`/api/phone/${verb}`, fields);
  if (!wrote.ok) return wrote;
  return isView(wrote.body) ? { ok: true, view: wrote.body } : { ok: false, why: UNREAD };
}
