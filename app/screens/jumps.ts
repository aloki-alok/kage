export type Jump = { key: string; session: string; at: number };

let target: Jump | undefined;
const listeners = new Set<() => void>();
const set = (next: Jump | undefined) => {
  target = next;
  listeners.forEach(tell => tell());
};

export const jumps = {
  get: () => target,
  to: (next: Jump) => set({ ...next }),
  done: (of: Jump) => { if (of === target) set(undefined); },
  watch: (tell: () => void) => {
    listeners.add(tell);
    return () => { listeners.delete(tell); };
  },
};
