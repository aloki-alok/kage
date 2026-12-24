const watchers = new Set<() => void>();

export const tellReached = () => { for (const heard of watchers) heard(); };

export function onReached(heard: () => void) {
  watchers.add(heard);
  return () => { watchers.delete(heard); };
}
