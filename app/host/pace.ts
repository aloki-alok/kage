import { readPref, usePref, writePref } from './prefs.ts';

const PREF = 'kage.talkPace';
export const PACES = { min: 0.8, max: 1.5, step: 0.1 } as const;
const NUDGE = 0.2;

const within = (pace: number) => Math.round(Math.min(PACES.max, Math.max(PACES.min, pace)) * 10) / 10;

const paceOf = (saved: string | undefined) => within(Number(saved) || 1);
export const pace = () => paceOf(readPref(PREF));
export function setPace(next: number): void {
  writePref(PREF, within(next) === 1 ? undefined : String(within(next)));
}
export const nudgePace = (way: 1 | -1) => setPace(pace() + way * NUDGE);
export const usePace = () => paceOf(usePref(PREF));
