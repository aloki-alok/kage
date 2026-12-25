import { useEffect, useState } from 'react';
import { readPref, watchPrefs, writePref } from '../host/prefs.ts';
import { awaySince } from '../hub-client/away.ts';

const LAST_HERE = 'kage.last-here', SINCE = 'kage.away-since';
const EVERY = 60_000;

const stamp = (key: string) => {
  const at = Number(readPref(key));
  return Number.isFinite(at) && at > 0 ? at : undefined;
};

function here() {
  if (document.visibilityState !== 'visible') return;
  const now = Date.now(), since = awaySince(stamp(LAST_HERE), stamp(SINCE), now);
  if (since !== undefined && stamp(SINCE) === undefined) writePref(SINCE, String(since));
  writePref(LAST_HERE, String(now));
}

export function usePresence() {
  useEffect(() => {
    here();
    const timer = setInterval(here, EVERY);
    document.addEventListener('visibilitychange', here);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', here);
    };
  }, []);
}

export function useAway() {
  const [since, setSince] = useState(() => stamp(SINCE));
  useEffect(() => {
    const unwatch = watchPrefs(() => setSince(stamp(SINCE)));
    setSince(stamp(SINCE));
    return () => { unwatch(); };
  }, []);
  return { since, dismiss: () => writePref(SINCE, undefined) };
}
