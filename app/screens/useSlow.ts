import { useEffect, useState } from 'react';

const SLOW_MS = 2000;

export function useSlow(busy: boolean, after = SLOW_MS) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), after);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [busy, after]);
  return busy && slow;
}
