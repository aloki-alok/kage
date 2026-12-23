import { useState } from 'react';
import { readPref, writePref } from '../host/prefs.ts';

export function useAnswerDrafts() {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  return {
    of: (id: string) => drafts[id] ?? readPref(`kage.answer.${id}`) ?? '',
    write(id: string, text: string) {
      writePref(`kage.answer.${id}`, text || undefined);
      setDrafts(d => ({ ...d, [id]: text }));
    },
  };
}
