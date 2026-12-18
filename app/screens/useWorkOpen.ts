import { useState } from 'react';
import type { ChatItem } from '../hub-client/chat.ts';

export type WorkView = { open: boolean; steps: boolean };

export function workView(items: readonly ChatItem[], open: string | undefined, closed: ReadonlySet<string>): (item: ChatItem) => WorkView {
  const lastWorkKey = [...items].reverse().find(i => i.kind === 'work')?.key;
  return item => {
    const isOpen = open === item.key || (open === undefined && item.key === lastWorkKey && !closed.has(item.key));
    return { open: isOpen, steps: isOpen };
  };
}

export function useWorkOpen(items: ChatItem[], open: string | undefined, onOpen: (key: string) => void) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const lastWorkKey = [...items].reverse().find(i => i.kind === 'work')?.key;
  const view = workView(items, open, closed);
  const onWork = (key: string) => {
    if (open === undefined && key === lastWorkKey && !closed.has(key)) { setClosed(s => new Set(s).add(key)); return; }
    setClosed(s => { if (!s.has(key)) return s; const next = new Set(s); next.delete(key); return next; });
    onOpen(key);
  };
  return { view, onWork };
}
