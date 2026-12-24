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

const EVERY_MS = 3_000;
const LONGEST_MS = 30_000;

export function watchLink(send: (event: LinkEvent) => void, poll = pollLink): { retry: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let round = 0, failures = 0, stopped = false;
  const ask = (opening: boolean) => {
    const mine = ++round;
    clearTimeout(timer);
    void poll(opening).then(event => {
      if (stopped || mine !== round) return;
      send(event);
      const pause = event.kind === 'answer' ? EVERY_MS : Math.min(EVERY_MS * 2 ** failures, LONGEST_MS);
      failures = event.kind === 'answer' ? 0 : failures + 1;
      timer = setTimeout(() => ask(false), pause);
    });
  };
  ask(true);
  return {
    retry: () => { failures = 0; ask(true); },
    stop: () => { stopped = true; clearTimeout(timer); },
  };
}
