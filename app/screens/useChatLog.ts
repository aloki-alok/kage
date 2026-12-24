import { useCallback, useEffect, useRef, useState } from 'react';
import { earlierJoin, fetchChatPage, joinPage, type ChatLog, type ChatRead } from '../hub-client/chat.ts';
import { forChat, pollDelay } from './chat-poll.ts';

export type ChatState = { log?: ChatLog; problem?: Exclude<ChatRead, { kind: 'page' }>; loadingEarlier?: boolean };

const kept = new Map<string, ChatLog>();
const keptState = (key: string, keep: boolean): ChatState & { of: string } => {
  const log = keep ? kept.get(key) : undefined;
  return { of: key, ...(log && { log }) };
};

export function useChatLog(key: string, keep = false): ChatState & { earlier: () => void } {
  const [state, setState] = useState<ChatState & { of?: string }>(() => keptState(key, keep));
  const log = useRef<ChatLog>(undefined);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let pulling = false;
    const start = keptState(key, keep);
    log.current = start.log;
    setState(start);
    async function pull(): Promise<void> {
      pulling = true;
      const read = await fetchChatPage(key, log.current && { after: log.current.next });
      pulling = false;
      if (stopped) return;
      if (read.kind !== 'page') {
        failures += 1;
        setState(s => ({ ...s, log: log.current, problem: read }));
      } else {
        const joined = joinPage(log.current, read.page);
        if (!joined) {
          log.current = undefined;
          return pull();
        }
        failures = 0;
        const grew = joined.entries.length !== log.current?.entries.length;
        log.current = joined;
        if (keep) kept.set(key, joined);
        setState(before => (grew || before.problem || !before.log ? { of: key, log: joined, loadingEarlier: before.loadingEarlier } : before));
      }
      timer = setTimeout(() => void pull(), pollDelay(failures, document.hidden));
    }
    function onShown() {
      if (document.hidden || pulling) return;
      clearTimeout(timer);
      void pull();
    }
    void pull();
    document.addEventListener('visibilitychange', onShown);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShown);
    };
  }, [key, keep]);
  const earlier = useCallback(() => {
    const now = log.current;
    const cursor = now && now.from > 0 ? { before: now.from, session: now.walk ?? now.session } : now?.prev ? { tail: now.prev } : undefined;
    if (!now || !cursor || state.loadingEarlier) return;
    setState(s => ({ ...s, loadingEarlier: true }));
    void fetchChatPage(key, cursor).then(read => {
      const joined = read.kind === 'page' && log.current ? earlierJoin(log.current, read.page) : undefined;
      if (joined) log.current = joined;
      setState(s => ({ ...s, log: log.current, loadingEarlier: false, ...(read.kind !== 'page' && { problem: read }) }));
    });
  }, [key, state.loadingEarlier]);
  return { ...forChat(state, key), earlier };
}
