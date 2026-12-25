import { useEffect, useState } from 'react';
import { readPref, watchPrefs, writePref } from '../host/prefs.ts';
import { awayWindow, watchActivity, type AwayWindow } from '../hub-client/away.ts';

const LAST_HERE = 'kage.last-here', FROM = 'kage.away-from', TO = 'kage.away-to';

const stamp = (key: string) => {
  const at = Number(readPref(key));
  return Number.isFinite(at) && at > 0 ? at : undefined;
};

function kept(): AwayWindow | undefined {
  const from = stamp(FROM), to = stamp(TO);
  return from === undefined || to === undefined ? undefined : { from, to };
}

function here() {
  if (document.visibilityState !== 'visible') return;
  const now = Date.now(), before = kept(), next = awayWindow(stamp(LAST_HERE), before, now);
  if (next && next !== before) {
    writePref(FROM, String(next.from));
    writePref(TO, String(next.to));
  }
  writePref(LAST_HERE, String(now));
}

export function usePresence() {
  useEffect(() => watchActivity(document, here, Date.now), []);
}

export function useAway() {
  const [window, setWindow] = useState(kept);
  useEffect(() => {
    const read = () => setWindow(now => {
      const next = kept();
      return next?.from === now?.from && next?.to === now?.to ? now : next;
    });
    const unwatch = watchPrefs(read);
    read();
    return () => { unwatch(); };
  }, []);
  return { window, dismiss: () => writePref(FROM, undefined) };
}
