import { useState } from 'react';

export function useDraft(saved: string) {
  const [draft, setDraft] = useState(saved), [from, setFrom] = useState(saved);
  if (from !== saved) { setFrom(saved); setDraft(saved); }
  return [draft, setDraft] as const;
}
