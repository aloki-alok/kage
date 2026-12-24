import { useMemo, useSyncExternalStore } from 'react';
import { readPref, writePref } from '../host/prefs.ts';

let typed: ReadonlyMap<string, string> = new Map();
const watchers = new Set<() => void>();
const watch = (heard: () => void) => { watchers.add(heard); return () => { watchers.delete(heard); }; };

export function writeAnswerDraft(id: string, text: string) {
  writePref(`kage.answer.${id}`, text || undefined);
  typed = new Map(typed).set(id, text);
  for (const heard of watchers) heard();
}

export function useAnswerDrafts() {
  const now = useSyncExternalStore(watch, () => typed);
  return useMemo(() => ({ of: (id: string) => now.get(id) ?? readPref(`kage.answer.${id}`) ?? '', write: writeAnswerDraft }), [now]);
}
