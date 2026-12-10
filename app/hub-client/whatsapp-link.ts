import { isObject } from './chat.ts';
import { writeTo } from './write.ts';

export type Link =
  | { phase: 'asking' }
  | { phase: 'starting' }
  | { phase: 'scan'; qr: string }
  | { phase: 'done' }
  | { phase: 'failed'; why: string };
export type LinkEvent = { kind: 'answer'; answer: unknown } | { kind: 'failed'; why: string };

export function nextLink(link: Link, event: LinkEvent): Link {
  if (link.phase === 'done') return link;
  if (event.kind === 'failed') return { phase: 'failed', why: event.why };
  const a = event.answer;
  if (!isObject(a) || typeof a.status !== 'string') return link;
  if (a.status === 'WORKING') return { phase: 'done' };
  if (a.status === 'SCAN_QR_CODE' && typeof a.qr === 'string') return { phase: 'scan', qr: a.qr };
  return { phase: 'starting' };
}

export async function pollLink(opening: boolean): Promise<LinkEvent> {
  const got = await writeTo('/api/act/whatsapp-link', opening ? { opening: true } : {});
  return got.ok ? { kind: 'answer', answer: got.body } : { kind: 'failed', why: got.why };
}
