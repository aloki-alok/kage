import { useCallback, useEffect, useRef, useState } from 'react';
import { earlierJoin, fetchChatPage, joinPage, type ChatLog, type ChatRead } from '../hub-client/chat.ts';

export type ChatState = { log?: ChatLog; problem?: Exclude<ChatRead, { kind: 'page' }>; loadingEarlier?: boolean };

const EVERY_MS = 1_000;
const SLOWEST_MS = 30_000;

export function pollDelay(failures: number, hidden: boolean): number {
  if (hidden) return SLOWEST_MS;
  return Math.min(SLOWEST_MS, EVERY_MS * 2 ** failures);
}

export function useChatLog(key: string): ChatState & { earlier: () => void } {
  const [state, setState] = useState<ChatState>({});
  const log = useRef<ChatLog>(undefined);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let pulling = false;
    log.current = undefined;
    setState({});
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
        setState(before => (grew || before.problem || !before.log ? { log: joined, loadingEarlier: before.loadingEarlier } : before));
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
  }, [key]);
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
  return { ...state, earlier };
}
