const EVERY_MS = 1_000;
const SLOWEST_MS = 30_000;

export function pollDelay(failures: number, hidden: boolean): number {
  if (hidden) return SLOWEST_MS;
  return Math.min(SLOWEST_MS, EVERY_MS * 2 ** failures);
}

export const forChat = <S extends { of?: string }>(held: S, key: string): Partial<S> => (held.of === key ? held : {});
