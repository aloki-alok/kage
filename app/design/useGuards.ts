import { useMemo, useRef } from 'react';
import { once } from './guard.ts';

export function useOnce<A extends unknown[]>(act: ((...args: A) => void | Promise<unknown>) | undefined): (...args: A) => void {
  const latest = useRef(act);
  latest.current = act;
  return useMemo(() => once((...args: A) => latest.current?.(...args)), []);
}
