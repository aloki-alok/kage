import type { ChatItem } from '../hub-client/chat.ts';

export type WorkView = { open: boolean; steps: boolean };

export function workView(items: readonly ChatItem[], open: string | undefined, closed: ReadonlySet<string>): (item: ChatItem) => WorkView {
  const lastWorkKey = [...items].reverse().find(i => i.kind === 'work')?.key;
  return item => {
    const isOpen = open === item.key || (open === undefined && item.key === lastWorkKey && !closed.has(item.key));
    return { open: isOpen, steps: isOpen };
  };
}

export type WorkOpen = { open: string | undefined; closed: ReadonlySet<string> };

export function clickWork(items: readonly ChatItem[], state: WorkOpen, key: string): WorkOpen {
  const item = items.find(i => i.key === key);
  const shown = item !== undefined && workView(items, state.open, state.closed)(item).open;
  const closed = new Set(state.closed);
  if (shown) return { open: state.open === key ? undefined : state.open, closed: closed.add(key) };
  const view = workView(items, state.open, state.closed);
  for (const other of items) if (other.key !== key && view(other).open) closed.add(other.key);
  closed.delete(key);
  return { open: key, closed };
}
