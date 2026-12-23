import { useSyncExternalStore } from 'react';

export const ALERT_PREVIEWS = 'kage.alertPreviews';

export function readPref(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch (e) {
    if (e instanceof DOMException) return undefined;
    throw e;
  }
}

const listeners = new Set<() => void>();

export function writePref(key: string, value: string | undefined): void {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (e) {
    if (!(e instanceof DOMException)) throw e;
  }
  for (const tell of listeners) tell();
}

function watch(tell: () => void) {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
}
export const usePref = (key: string) => useSyncExternalStore(watch, () => readPref(key));

export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(() => true, (e: unknown) => {
    if (e instanceof DOMException) return false;
    throw e;
  });
}
