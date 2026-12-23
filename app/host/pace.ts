import { useSyncExternalStore } from 'react';
import { readPref, writePref } from './prefs.ts';

const PREF = 'kage.talkPace';
export const PACES = { min: 0.8, max: 1.5, step: 0.1 } as const;
const NUDGE = 0.2;
const listeners = new Set<() => void>();

const within = (pace: number) => Math.round(Math.min(PACES.max, Math.max(PACES.min, pace)) * 10) / 10;

export const pace = () => within(Number(readPref(PREF)) || 1);
export function setPace(next: number): void {
  writePref(PREF, within(next) === 1 ? undefined : String(within(next)));
  for (const tell of listeners) tell();
}
export const nudgePace = (way: 1 | -1) => setPace(pace() + way * NUDGE);

function watch(tell: () => void) {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
}
export const usePace = () => useSyncExternalStore(watch, pace);
