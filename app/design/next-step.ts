const TOO_FAST_MS = 600;

export const nextStep = (askedAt: number | undefined, now: number): 'ask' | 'wait' | 'go' => {
  if (askedAt === undefined) return 'ask';
  return now - askedAt < TOO_FAST_MS ? 'wait' : 'go';
};
