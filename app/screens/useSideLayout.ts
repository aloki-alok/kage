import { useEffect, useState } from 'react';
import { readSide, toggleSide, writeSide, type Side } from '../design/side-width.ts';
import type { Edge } from '../design/Frame.tsx';
import { readPref, writePref } from '../host/prefs.ts';
import { onMac, sideKey, sideKeyLabel } from '../host/keys.ts';

const SIDE_PREF = 'kage.sidebar';

const edgeLabel = (side: Side, key: string) => (side.collapsed ? `Drag to show the list, or press ${key}` : `Drag to resize the list. ${key} hides it`);

export function useSideLayout() {
  const [side, setSide] = useState(() => readSide(readPref(SIDE_PREF)));
  const mac = onMac(navigator);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!sideKey(event, mac)) return;
      event.preventDefault();
      setSide(was => { const next = toggleSide(was); writePref(SIDE_PREF, writeSide(next)); return next; });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mac]);

  const edge: Edge = {
    side,
    label: edgeLabel(side, sideKeyLabel(mac)),
    onChange: (next, done) => { setSide(next); if (done) writePref(SIDE_PREF, writeSide(next)); },
  };
  const show = (on: boolean) => {
    setSide(was => { if (was.collapsed !== on) return was; const next = toggleSide(was); writePref(SIDE_PREF, writeSide(next)); return next; });
  };
  return { show, edge };
}
