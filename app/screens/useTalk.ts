import { useCallback, useEffect, useRef, useState } from 'react';
import { startTalk, type TalkView } from './talk-session.ts';

export function useTalk() {
  const [view, setView] = useState<TalkView>();
  const [why, setWhy] = useState<string>();
  const place = useRef('');
  const live = useRef<ReturnType<typeof startTalk>>(undefined);
  const end = useCallback(() => live.current?.end(), []);
  const endFor = useCallback((reason: string) => live.current?.end(reason), []);
  const start = useCallback((key: string, title: string) => {
    if (live.current) return;
    place.current = title;
    setWhy(undefined);
    live.current = startTalk(key, (next, reason) => { setView(next); if (!next) { live.current = undefined; setWhy(reason); } });
  }, []);
  useEffect(() => { addEventListener('pagehide', end); return () => { removeEventListener('pagehide', end); end(); }; }, [end]);
  return {
    view, why, start, end, endFor, key: live.current?.key, place: place.current,
    mute: useCallback((on: boolean) => live.current?.mute(on), []),
    level: useCallback(() => live.current?.level() ?? 0, []),
  };
}

export type Talk = ReturnType<typeof useTalk>;
