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
