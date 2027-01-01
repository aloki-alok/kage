import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { earlierJoin, fetchChatPage, joinPage, type ChatLog, type ChatRead } from '../hub-client/chat.ts';
import { onReached } from '../hub-client/reached.ts';
import { outbox } from './app-outbox.ts';
import { forChat, keepAsking, readOn } from './chat-poll.ts';
import { sentBefore } from './outbox.ts';

export type ChatState = { log?: ChatLog; problem?: Exclude<ChatRead, { kind: 'page' }>; loadingEarlier?: boolean; retrying?: boolean };

const kept = new Map<string, ChatLog>();
const keptState = (key: string, keep: boolean): ChatState & { of: string } => {
  const log = keep ? kept.get(key) : undefined;
  return { of: key, ...(log && { log }) };
};

type Held = ChatState & { of?: string };

function useEarlier(key: string, log: RefObject<ChatLog | undefined>, loading: boolean | undefined, setState: Dispatch<SetStateAction<Held>>) {
  return useCallback(() => {
    const now = log.current;
    const cursor = now && now.from > 0 ? { before: now.from, session: now.walk ?? now.session } : now?.prev ? { tail: now.prev } : undefined;
    if (!now || !cursor || loading) return;
    setState(s => ({ ...s, loadingEarlier: true }));
    void fetchChatPage(key, cursor).then(read => {
      const joined = read.kind === 'page' && log.current ? earlierJoin(log.current, read.page) : undefined;
      if (joined) log.current = joined;
      setState(s => ({ ...s, log: log.current, loadingEarlier: false, ...(read.kind !== 'page' && { problem: read }) }));
    });
  }, [key, loading]);
}

export function useChatLog(key: string, keep = false): ChatState & { earlier: () => void; retry: () => void } {
  const [state, setState] = useState<Held>(() => keptState(key, keep));
  const log = useRef<ChatLog>(undefined), again = useRef<() => void>(undefined);
  useEffect(() => {
    let failures = 0;
    const start = keptState(key, keep);
    log.current = start.log;
    setState(start);
    async function pull(stopped: () => boolean): Promise<number> {
      const read = await readOn({ log: log.current, page: at => fetchChatPage(key, at), sentBefore: opened => sentBefore(outbox.of(key), opened) });
      if (stopped()) return failures;
      if (read.kind !== 'page') {
        setState(s => ({ ...s, log: log.current, problem: read, retrying: false }));
        return ++failures;
      }
      const joined = joinPage(log.current, read.page);
      if (!joined) {
        log.current = undefined;
        return pull(stopped);
      }
      failures = 0;
      const grew = joined.entries.length !== log.current?.entries.length;
      log.current = joined;
      if (keep) kept.set(key, joined);
      setState(before => (grew || before.problem || !before.log ? { of: key, log: joined, loadingEarlier: before.loadingEarlier } : before));
      return failures;
    }
    const asking = keepAsking(pull), unwatch = onReached(asking.now);
    again.current = asking.now;
    document.addEventListener('visibilitychange', asking.now);
    return () => {
      asking.stop();
      document.removeEventListener('visibilitychange', asking.now);
      unwatch();
    };
  }, [key, keep]);
  const retry = useCallback(() => {
    setState(s => ({ ...s, retrying: true }));
    again.current?.();
  }, []);
  return { ...forChat(state, key), retry, earlier: useEarlier(key, log, state.loadingEarlier, setState) };
}
