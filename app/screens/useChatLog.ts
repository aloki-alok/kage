import { useEffect, useState } from 'react';
import { fetchChatPage, joinPage, type ChatLog, type ChatRead } from '../hub-client/chat.ts';

export type ChatState = { log?: ChatLog; problem?: Exclude<ChatRead, { kind: 'page' }> };

const EVERY_MS = 1_000;

export function useChatLog(key: string): ChatState {
  const [state, setState] = useState<ChatState>({});
  useEffect(() => {
    let log: ChatLog | undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({});
    async function pull(): Promise<void> {
      const read = await fetchChatPage(key, log?.next);
      if (stopped) return;
      if (read.kind !== 'page') {
        setState({ log, problem: read });
      } else {
        const joined = joinPage(log, read.page);
        if (!joined) {
          log = undefined;
          return pull();
        }
        const grew = joined.entries.length !== log?.entries.length;
        log = joined;
        const now = joined;
        setState(before => (grew || before.problem || !before.log ? { log: now } : before));
      }
      timer = setTimeout(() => void pull(), EVERY_MS);
    }
    void pull();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [key]);
  return state;
}
