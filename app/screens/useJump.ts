import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ChatItem } from '../hub-client/chat.ts';
import { findMessage } from '../hub-client/search.ts';
import { jumps } from './jumps.ts';
import type { ChatState } from './useChatLog.ts';

export type Mark = { chat: string; item: string };

const GONE_FOR = 5000;

export function useJump(chat: string, state: ChatState & { earlier: () => void }, items: readonly ChatItem[]): { mark: Mark | undefined; say: string | undefined } {
  const target = useSyncExternalStore(jumps.watch, jumps.get);
  const mine = target?.key === chat ? target : undefined;
  const spot = mine && findMessage(items, state.log, mine.at, mine.session);
  const [mark, setMark] = useState<Mark>();
  useEffect(() => {
    if (!mine || !spot) return;
    if (spot.kind === 'found') {
      setMark({ chat, item: spot.key });
      jumps.done(mine);
    }
    if (spot.kind === 'earlier' && !state.loadingEarlier && !state.problem) state.earlier();
  }, [mine, spot?.kind, state.log, state.loadingEarlier, state.problem]);
  const missing = spot?.kind === 'missing';
  useEffect(() => {
    if (!mine || !missing) return;
    const timer = setTimeout(() => jumps.done(mine), GONE_FOR);
    return () => clearTimeout(timer);
  }, [mine, missing]);
  const say = missing ? 'That message is no longer in this chat.' : spot && spot.kind !== 'found' && !state.problem ? 'Finding the message…' : undefined;
  return { mark: mark?.chat === chat ? mark : undefined, say };
}
