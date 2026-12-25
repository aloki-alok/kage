import { useState, type KeyboardEvent } from 'react';
import { nextStep } from './next-step.ts';

export const ignoreHeldKey = (event: KeyboardEvent) => { if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault(); };

export function useAskTwice() {
  const [askedAt, setAskedAt] = useState<number>();
  const press = () => {
    const step = nextStep(askedAt, Date.now());
    if (step === 'ask') setAskedAt(Date.now());
    return step === 'go';
  };
  return { asked: askedAt !== undefined, press };
}
