import type { TalkEvent, TalkStep } from '../../src/core/app-contract.ts';
import { bodyOf } from './fetch.ts';
import { APP_GONE } from './words.ts';

const GONE = APP_GONE;

async function failure(res: Response): Promise<string> {
  const body = await bodyOf(res);
  return typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : `Kage answered with error ${res.status}.`;
}

export async function talkStep(step: Exclude<TalkStep, 'end' | 'check' | 'sample' | 'mark'>, params: Record<string, string>, clip: Int16Array<ArrayBuffer> | undefined, signal: AbortSignal, onEvent: (e: TalkEvent) => void): Promise<void> {
  const res = await fetch(`/api/talk/${step}?${new URLSearchParams(params)}`, { method: 'POST', credentials: 'same-origin', signal, ...(clip && { body: clip, headers: { 'content-type': 'application/octet-stream' } }) })
    .catch((e: unknown) => { throw e instanceof TypeError ? new Error(GONE) : e; });
  if (!res.ok || !res.body) throw new Error(await failure(res));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let held = '';
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    const lines = (held + part.value).split('\n');
    held = lines.pop()!;
    for (const line of lines) onEvent(JSON.parse(line) as TalkEvent);
  }
}

export async function checkVoiceHost(host: string): Promise<{ ready: boolean; why?: string }> {
  const res = await fetch(`/api/talk/check?${new URLSearchParams({ host })}`, { method: 'POST', credentials: 'same-origin' }).catch((e: unknown) => { throw e instanceof TypeError ? new Error(GONE) : e; });
  return res.ok ? await res.json() as { ready: boolean; why?: string } : { ready: false, why: await failure(res) };
}

export async function voiceSample(voice: string): Promise<ArrayBuffer> {
  const res = await fetch(`/api/talk/sample?${new URLSearchParams({ voice })}`, { method: 'POST', credentials: 'same-origin' }).catch((e: unknown) => { throw e instanceof TypeError ? new Error(GONE) : e; });
  if (!res.ok) throw new Error(await failure(res));
  return res.arrayBuffer();
}

export function markTalk(talk: string, what: 'played' | 'silent' | 'no-answer' | 'mic-lost', ms: number): void {
  fetch(`/api/talk/mark?${new URLSearchParams({ talk, what, ms: String(ms) })}`, { method: 'POST', credentials: 'same-origin' }).catch((e: unknown) => console.error('Kage did not hear what happened on the page:', e));
}

export function endTalk(talk: string): void {
  fetch(`/api/talk/end?talk=${talk}`, { method: 'POST', credentials: 'same-origin', keepalive: true }).catch((e: unknown) => console.error('Kage did not hear the talk end:', e));
}
