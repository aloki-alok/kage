import type { ChatItem } from '../hub-client/chat.ts';

export type WorkView = { open: boolean; steps: boolean };

export function workView(items: readonly ChatItem[], open: string | undefined, closed: ReadonlySet<string>): (item: ChatItem) => WorkView {
  const lastWorkKey = [...items].reverse().find(i => i.kind === 'work')?.key;
  return item => {
    const isOpen = open === item.key || (open === undefined && item.key === lastWorkKey && !closed.has(item.key));
    return { open: isOpen, steps: isOpen };
  };
}
