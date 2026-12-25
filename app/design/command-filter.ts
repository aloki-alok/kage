export type CommandEntry = { id: string; group: string; label: string; hint?: string | undefined; detail?: string };

export function filterCommands<T extends CommandEntry>(items: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...items];
  return items.filter(item => {
    const text = `${item.group} ${item.label} ${item.hint ?? ''}`.toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function groupCommands<T extends CommandEntry>(items: readonly T[]): { group: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  return [...groups].map(([group, list]) => ({ group, items: list }));
}

export function moveActive(active: number, count: number, key: string): number {
  if (count === 0) return 0;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowDown') return (active + 1) % count;
  if (key === 'ArrowUp') return (active - 1 + count) % count;
  return active;
}
