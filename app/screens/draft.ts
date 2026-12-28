export type Draft = { from: string; text: string; failed?: true };

export const draftOf = (saved: string): Draft => ({ from: saved, text: saved });

export const typedDraft = (draft: Draft, text: string): Draft => ({ from: draft.from, text });

export const saveFailed = (draft: Draft, sent: string): Draft => ({ from: draft.from, text: sent, failed: true });

export const followSaved = (draft: Draft, saved: string): Draft => {
  if (draft.from === saved) return draft;
  return draft.failed ? { ...draft, from: saved } : draftOf(saved);
};
