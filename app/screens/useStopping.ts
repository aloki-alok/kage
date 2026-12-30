import { useCallback, useEffect, useState } from 'react';
import { act } from '../hub-client/chat.ts';
import { outbox } from './app-outbox.ts';
import { stopper } from './stopping.ts';

const GOES_ON_MS = 5_000;

async function endWork(key: string): Promise<boolean> {
  const r = await act('end', { key, cut: true });
  outbox.setProblem(key, r.ok ? undefined : r.why);
  return r.ok;
}

export function useStopping(key: string, working: boolean) {
  const [shown, setShown] = useState<string>();
  const [stops] = useState(() => stopper({ ask: endWork, show: setShown, later: run => { setTimeout(run, GOES_ON_MS); } }));
  useEffect(() => { if (!working) stops.over(key); }, [working, key, stops]);
  const stop = useCallback(() => stops.press(key), [key, stops]);
  return { stop, stopping: shown === key };
}
