const drafts = new Map<string, string>();

export function askDraft(title: string, was: string) {
  const key = `${title}\n${was}`;
  return { value: () => drafts.get(key) ?? was, keep: (typed: string) => void drafts.set(key, typed), drop: () => void drafts.delete(key) };
}
