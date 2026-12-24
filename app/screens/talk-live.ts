type At = { phase?: string; live?: number };

export const liveAt = (before: At, next: At, now: number) => before.live ?? (next.phase && next.phase !== 'connecting' ? now : undefined);
