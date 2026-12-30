import { useCallback, useEffect, useState } from 'react';
import { readSide, toggleSide, writeSide, type Side } from '../design/side-width.ts';
import type { Edge } from '../design/Frame.tsx';
import { readPref, writePref } from '../host/prefs.ts';
import { onMac, sideKey, sideKeyLabel } from '../host/keys.ts';

const NARROW = '(max-width: 719px)';
const SIDE_PREF = 'kage.sidebar';

const edgeLabel = (side: Side, key: string) => (side.collapsed ? `Drag to show the list, or press ${key}` : `Drag to resize the list. ${key} hides it`);

export function useSideLayout(view: string) {
  const [hidden, setHidden] = useState(true);
  const [side, setSide] = useState(() => readSide(readPref(SIDE_PREF)));
  const [asked, setAsked] = useState(false);
  const mac = onMac(navigator);
  const show = useCallback((on: boolean) => {
    setAsked(true);
    setHidden(!on);
    setSide(was => { if (was.collapsed !== on) return was; const next = toggleSide(was); writePref(SIDE_PREF, writeSide(next)); return next; });
  }, []);

  useEffect(() => {
    if (matchMedia(NARROW).matches) setHidden(true);
  }, [view]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && matchMedia(NARROW).matches && !document.querySelector('[role=dialog]')) return setHidden(true);
      if (!sideKey(event, mac)) return;
      event.preventDefault();
      if (document.querySelector('[data-arriving]')) return show(true);
      if (matchMedia(NARROW).matches) { setHidden(was => !was); return; }
      setSide(was => { const next = toggleSide(was); writePref(SIDE_PREF, writeSide(next)); return next; });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mac, show]);

  const edge: Edge = {
    side,
    label: edgeLabel(side, sideKeyLabel(mac)),
    onChange: (next, done) => { setSide(next); if (done) writePref(SIDE_PREF, writeSide(next)); },
  };
  const closeDrawer = () => { if (matchMedia(NARROW).matches) setHidden(true); };
  return { asked, show, hidden, setHidden, closeDrawer, edge };
}
