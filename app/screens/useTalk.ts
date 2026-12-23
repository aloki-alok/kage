import { useCallback, useEffect, useRef, useState } from 'react';
import type { TalkSpeed } from '../hub-client/settings.ts';
import type { SettingsState } from './useSettings.ts';
import { cue, cuesOn, setCues } from '../host/cues.ts';
import { startTalk, type TalkView } from './talk-session.ts';

export function useTalk(settings: SettingsState) {
  const speed = settings.view.talk.speed, { change } = settings;
  const latest = useRef({ speed, change });
  useEffect(() => { latest.current = { speed, change }; }, [speed, change]);
  const setSpeed = useCallback((next: TalkSpeed) => { cue(next); void latest.current.change({ talkSpeed: next }, v => ({ ...v, talk: { ...v.talk, speed: next } })); }, []);
  const [sounds, setSounds] = useState(cuesOn);
  const [view, setView] = useState<TalkView>();
  const [why, setWhy] = useState<string>();
  const place = useRef('');
  const live = useRef<ReturnType<typeof startTalk>>(undefined);
  const end = useCallback(() => live.current?.end(), []);
  const start = useCallback((key: string, title: string) => {
    if (live.current) return;
    place.current = title;
    setWhy(undefined);
    live.current = startTalk(key, (next, reason) => { setView(next); if (!next) { live.current = undefined; setWhy(reason); } }, { quick: () => latest.current.speed === 'fast', set: setSpeed });
  }, [setSpeed]);
  useEffect(() => { addEventListener('pagehide', end); return () => { removeEventListener('pagehide', end); end(); }; }, [end]);
  return {
    view, why, start, end, speed, setSpeed, sounds,
    setSounds: useCallback((on: boolean) => { setCues(on); setSounds(on); if (on) cue('sent'); }, []), key: live.current?.key, place: place.current,
    mute: useCallback((on: boolean) => live.current?.mute(on), []),
    pick: useCallback((id: string) => void live.current?.pick(id), []),
    level: useCallback(() => live.current?.level() ?? 0, []),
  };
}

export type Talk = ReturnType<typeof useTalk>;
