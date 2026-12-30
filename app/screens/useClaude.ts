import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { liveClaude, type ClaudeState } from '../hub-client/claude.ts';
import { online } from '../host/online.ts';

const WAITING_EVERY_MS = 3000;
const AWAY_EVERY_MS = 10_000;

export function useClaude({ preview = false, on = true, ownToken = false, callTrouble = '' }) {
  const [claude] = useState(() => liveClaude(preview, online));
  const asked = on && !ownToken && !preview;
  const read = useSyncExternalStore(claude.watch, claude.state);
  const state: ClaudeState = ownToken ? 'in' : preview && read === 'checking' ? 'out' : read;
  const wasOut = useRef(false);
  wasOut.current ||= state === 'out' || state === 'waiting';
  useEffect(() => {
    if (!asked) return;
    const check = () => void claude.check();
    check();
    const events = ['focus', 'online', 'offline'];
    events.forEach(e => window.addEventListener(e, check));
    return () => events.forEach(e => window.removeEventListener(e, check));
  }, [asked, claude, callTrouble]);
  useEffect(() => {
    if (!asked || state === 'in' || state === 'checking') return;
    const again = setInterval(() => void claude.check(), state === 'waiting' ? WAITING_EVERY_MS : AWAY_EVERY_MS);
    return () => clearInterval(again);
  }, [asked, state, claude]);
  return { state, justSignedIn: wasOut.current && state === 'in', signIn: () => void claude.start(), cancel: claude.cancel, recheck: () => void claude.recheck() };
}

export type Claude = ReturnType<typeof useClaude>;
