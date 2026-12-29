export type Draft = { from: string; text: string; save?: symbol; failed?: true };

export const draftOf = (saved: string): Draft => ({ from: saved, text: saved });

export const typedDraft = (draft: Draft, text: string, save?: symbol): Draft => ({ from: draft.from, text, save });

export const saveFailed = (draft: Draft, sent: string, save: symbol): Draft => (draft.save === save ? { from: draft.from, text: sent, save, failed: true } : draft);

export const followSaved = (draft: Draft, saved: string): Draft => {
  if (draft.from === saved) return draft;
  return draft.failed ? { ...draft, from: saved } : { ...draftOf(saved), save: draft.save };
};
