import { useSyncExternalStore } from 'react';
import { cuesOn } from './cues.ts';
import { pace } from './pace.ts';
import { readPref, watchPrefs } from './prefs.ts';
import { savedTheme } from './theme.ts';

export const usePref = (key: string) => useSyncExternalStore(watchPrefs, () => readPref(key));
export const useCuesOn = () => useSyncExternalStore(watchPrefs, cuesOn);
export const usePace = () => useSyncExternalStore(watchPrefs, pace);
export const useTheme = () => useSyncExternalStore(watchPrefs, savedTheme);
