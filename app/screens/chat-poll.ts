import type { ChatCursor } from '../../src/core/app-contract.ts';
import type { ChatLog, ChatRead } from '../hub-client/chat.ts';

const EVERY_MS = 1_000;
const SLOWEST_MS = 30_000;

export function pollDelay(failures: number, hidden: boolean): number {
  if (hidden) return SLOWEST_MS;
  return Math.min(SLOWEST_MS, EVERY_MS * 2 ** failures);
}

export function keepAsking(ask: (stopped: () => boolean) => Promise<number>) {
  let stopped = false, asking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function run() {
    clearTimeout(timer);
    asking = true;
    const failures = await ask(() => stopped);
    asking = false;
    if (!stopped) timer = setTimeout(() => void run(), pollDelay(failures, document.hidden));
  }
  void run();
  return {
    now: () => { if (!stopped && !asking && !document.hidden) void run(); },
    stop: () => { stopped = true; clearTimeout(timer); },
  };
}

export const forChat = <S extends { of?: string }>(held: S, key: string): Partial<S> => (held.of === key ? held : {});

type Reading = { log: ChatLog | undefined; page: (at?: ChatCursor) => Promise<ChatRead>; sentBefore: (opened: ChatLog) => number | undefined };

export async function readOn({ log, page, sentBefore }: Reading): Promise<ChatRead> {
  if (log) return page({ after: log.next });
  const opened = await page();
  const after = opened.kind === 'page' ? sentBefore(opened.page) : undefined;
  return after === undefined ? opened : page({ after });
}
