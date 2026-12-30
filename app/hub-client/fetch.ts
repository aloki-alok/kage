import { whileSending } from './new-build.ts';

export type Got = { status: number; body: unknown } | { status: 'closed' };

export async function bodyOf(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch (e) {
    if (e instanceof SyntaxError || (e instanceof DOMException && e.name === 'SyntaxError')) return null;
    throw e;
  }
}

export const unreached = (e: unknown) => e instanceof TypeError || (e instanceof DOMException && e.name === 'TimeoutError');

export const timedOut = (signal: AbortSignal | undefined) => signal?.reason instanceof DOMException && signal.reason.name === 'TimeoutError';

export async function getJson(path: string, signal?: AbortSignal): Promise<Got> {
  try {
    const res = await fetch(path, { signal, credentials: 'same-origin', cache: 'no-store' });
    return { status: res.status, body: await bodyOf(res) };
  } catch (e) {
    if (!unreached(e)) throw e;
    return { status: 'closed' };
  }
}

export async function fetchText(path: string): Promise<string | undefined> {
  try {
    const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
    return res.ok ? await res.text() : undefined;
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    return undefined;
  }
}

const OUTLIVES_PAGE = 16_000;

export async function postJson(path: string, fields: object, signal?: AbortSignal): Promise<Got> {
  try {
    const body = JSON.stringify(fields);
    const res = await whileSending(fetch(path, { signal, method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body, keepalive: body.length < OUTLIVES_PAGE }));
    return { status: res.status, body: await bodyOf(res) };
  } catch (e) {
    if (!unreached(e)) throw e;
    return { status: 'closed' };
  }
}
