import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createSheetMotion, type SheetMotion } from './sheet-motion.ts';
import { SheetBack } from './sheet-back.ts';
import { listenForDrag } from './sheet-drag.ts';

const FADE_MS = 150;

function stageFor(sheet: HTMLElement, scrim: () => HTMLElement | null, closed: () => void) {
  return createSheetMotion({
    height: () => sheet.offsetHeight,
    now: () => performance.now(),
    paint: y => {
      sheet.style.transform = `translateY(${y}px)`;
      scrim()?.style.setProperty('opacity', String(1 - Math.min(1, Math.max(0, y / sheet.offsetHeight))));
    },
    frame: run => { const id = requestAnimationFrame(run); return () => cancelAnimationFrame(id); },
    still: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
    fade: (shown, then) => {
      for (const el of [sheet, scrim()]) el?.animate([{ opacity: shown ? 0 : 1 }, { opacity: shown ? 1 : 0 }], { duration: FADE_MS, fill: 'forwards' });
      setTimeout(then, FADE_MS);
    },
    closed,
  });
}

export function useSheetMotion(open: boolean, onOpenChange: (open: boolean) => void) {
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const motion = useRef<SheetMotion>(undefined);
  const latest = useRef({ open, onOpenChange });
  latest.current = { open, onOpenChange };
  const sheetBack = useContext(SheetBack);

  useLayoutEffect(() => {
    if (!sheet) return;
    const made = stageFor(sheet, () => scrim.current, () => {
      setPresent(false);
      if (latest.current.open) latest.current.onOpenChange(false);
    });
    motion.current = made;
    made.open();
    const stopListening = listenForDrag(sheet, made);
    return () => { made.stop(); stopListening(); motion.current = undefined; };
  }, [sheet]);
  useEffect(() => {
    if (open) motion.current?.show();
    else motion.current?.close();
  }, [open]);
  useEffect(() => (open && sheetBack ? sheetBack(() => motion.current?.close()) : undefined), [open, sheetBack]);

  return { present, setSheet, scrim, close: () => motion.current?.close() };
}
