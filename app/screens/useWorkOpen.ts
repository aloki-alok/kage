import { useState } from 'react';
import type { ChatItem } from '../hub-client/chat.ts';
import { clickWork, workView } from './work-view.ts';

export function useWorkOpen(items: ChatItem[], open: string | undefined, onOpen: (key: string | undefined) => void) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const view = workView(items, open, closed);
  const onWork = (key: string) => {
    const next = clickWork(items, { open, closed }, key);
    setClosed(next.closed);
    if (next.open !== open) onOpen(next.open);
  };
  return { view, onWork };
}
