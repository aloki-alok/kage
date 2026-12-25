import type { VoicesView, Whose } from '../../src/core/app-contract.ts';
import { bodyOf } from './fetch.ts';
import { APP_GONE } from './words.ts';

type Clip = Int16Array<ArrayBuffer>;

async function ask<T>(step: string, params: Record<string, string> = {}, clip?: Clip): Promise<T> {
  const res = await fetch(`/api/talk/${step}?${new URLSearchParams(params)}`, { method: 'POST', credentials: 'same-origin', ...(clip && { body: clip, headers: { 'content-type': 'application/octet-stream' } }) })
    .catch((e: unknown) => { throw e instanceof TypeError ? new Error(APP_GONE) : e; });
  const body = await bodyOf(res);
  if (!res.ok) throw new Error(typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : `Kage answered with error ${res.status}.`);
  return body as T;
}

export const loadVoices = () => ask<VoicesView>('voices');
export const teachVoice = (clip: Clip, name?: string) => ask<VoicesView>('teach', name ? { name } : {}, clip);
export const forgetVoice = (name?: string) => ask<VoicesView>('forget', name ? { name } : {});
export const onlyMe = (on: boolean) => ask<VoicesView>('only-me', { on: on ? '1' : '0' });
export const whoseVoice = (clip: Clip) => ask<{ whose: Whose | null }>('whose', {}, clip).then(r => r.whose);

export const whoWords = (whose: Whose): string => (whose.mine ? 'That is you' : whose.name ? `That is ${whose.name}` : 'Someone else');
export function whoIsKnown({ on, others }: VoicesView): string {
  const known = others.length ? `Knows you and ${others.length === 1 ? others[0] : `${others.length} others`}` : 'Knows your voice';
  return on ? known : `${known}, but still answers everyone`;
}
