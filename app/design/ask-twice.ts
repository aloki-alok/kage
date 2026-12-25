import { useState } from 'react';

const TOO_FAST_MS = 600;

export const nextStep = (askedAt: number | undefined, now: number): 'ask' | 'wait' | 'go' => {
  if (askedAt === undefined) return 'ask';
  return now - askedAt < TOO_FAST_MS ? 'wait' : 'go';
};

export function useAskTwice() {
  const [askedAt, setAskedAt] = useState<number>();
  const press = () => {
    const step = nextStep(askedAt, Date.now());
    if (step === 'ask') setAskedAt(Date.now());
    return step === 'go';
  };
  return { asked: askedAt !== undefined, press };
}
