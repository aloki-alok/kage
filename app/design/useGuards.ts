import { useEffect, useMemo, useRef, useState } from 'react';
import { SETTLE_MS, once } from './guard.ts';

export function useOnce<A extends unknown[]>(act: ((...args: A) => void | Promise<unknown>) | undefined): (...args: A) => void {
  const latest = useRef(act);
  latest.current = act;
  return useMemo(() => once((...args: A) => latest.current?.(...args)), []);
}

export function useSettled(ms = SETTLE_MS): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return settled;
}
