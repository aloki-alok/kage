import { useState } from 'react';
import { draftOf, followSaved, saveFailed, typedDraft } from './draft.ts';

export function useDraft(saved: string) {
  const [held, setHeld] = useState(() => draftOf(saved)), draft = followSaved(held, saved);
  if (draft !== held) setHeld(draft);
  const set = (text: string) => setHeld(now => typedDraft(now, text));
  const sending = (sent: string, save: Promise<boolean>) => {
    const mark = Symbol();
    setHeld(now => typedDraft(now, sent, mark));
    void save.then(ok => { if (!ok) setHeld(now => saveFailed(now, sent, mark)); });
  };
  return [draft.text, set, sending] as const;
}
