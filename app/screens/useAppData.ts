import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { APP_STREAMED, type AppOrder } from '../../src/core/app-contract.ts';
import { fetchHealth, latestAnswer, type Health, type Runner } from '../hub-client/health.ts';
import { phoneLink } from '../hub-client/link.ts';
import { throughDoor } from '../hub-client/door.ts';
import { checkOwnBuild, holdReload, openLive } from '../hub-client/live.ts';
import { tellReached } from '../hub-client/reached.ts';
import { online, watchOnline } from '../host/online.ts';
import { logoName, shownName, titled } from '../hub-client/kage-name.ts';
import { MAIN_ROW, readSidebar, type Sidebar } from '../hub-client/sidebar.ts';
import { useInbox } from './useInbox.ts';
import { useManage } from './useManage.ts';
import { useSettings } from './useSettings.ts';
import { useTalk } from './useTalk.ts';
import { useAnswered } from './useWaits.ts';

const TROUBLE_RECHECK_MS = 5_000;
const DOWN_RECHECK_MS = 4_000;
const READY_RECHECK_MS = 15_000;
const UNKNOWN: Runner = { state: 'unknown' };
export const EMPTY: Sidebar = { pinned: MAIN_ROW, handled: [], needs: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [], archived: [] };

function useLiveSidebar({ on, keep }: { on: boolean; keep: boolean }, attempt: number, onTrouble: (why: string) => void, onFine: () => void): { sidebar?: Sidebar; orders?: AppOrder[]; complete: boolean } {
  const [answers, setAnswers] = useState<Map<string, unknown>>(new Map());
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    const close = openLive(answer => {
      const type = (answer as { type?: unknown }).type;
      if (typeof type !== 'string') return;
      setAnswers(before => new Map(before).set(type, answer));
      setNow(Date.now());
      onFine();
    }, onTrouble);
    return () => { clearInterval(tick); close(); };
  }, [on, attempt, onTrouble, onFine]);
  const sidebar = useMemo(() => [...answers.values()].reduce<Sidebar>((s, answer) => readSidebar(s, answer, now), EMPTY), [answers, now]);
  if ((!on && !keep) || !answers.size) return { complete: false };
  const { orders } = (answers.get('threads') ?? {}) as { orders?: AppOrder[] };
  return { sidebar, ...orders && { orders }, complete: APP_STREAMED.every(t => answers.has(t)) };
}

function useHealth() {
  const [health, setHealth] = useState<Health>();
  const [look] = useState(() => latestAnswer(fetchHealth, setHealth));
  const [checking, setChecking] = useState(false);
  const [trouble, setTrouble] = useState<string>();
  const check = useCallback(() => {
    setChecking(true);
    look().finally(() => setChecking(false));
  }, [look]);
  useEffect(check, [check]);
  const lastTrouble = useRef(0);
  const onTrouble = useCallback((why: string) => {
    setTrouble(why);
    if (Date.now() - lastTrouble.current < TROUBLE_RECHECK_MS) return;
    lastTrouble.current = Date.now();
    check();
  }, [check]);
  const [attempt, setAttempt] = useState(0);
  const onFine = useCallback(() => setTrouble(undefined), []);
  const retry = useCallback(() => { setTrouble(undefined); setAttempt(n => n + 1); check(); }, [check]);
  useEffect(() => {
    if (!health) return;
    const again = setInterval(health.kind === 'ready' ? () => void look() : check, health.kind === 'ready' ? READY_RECHECK_MS : DOWN_RECHECK_MS);
    return () => clearInterval(again);
  }, [health?.kind, check, look]);
  const reached = health?.kind === 'ready';
  useEffect(() => {
    if (!reached) return;
    tellReached();
    if (throughDoor) void checkOwnBuild();
  }, [reached]);
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', back);
    const unwatch = watchOnline(back);
    return () => { document.removeEventListener('visibilitychange', back); unwatch(); };
  }, [check]);
  return { health, checking, trouble, check, onTrouble, onFine, retry, attempt };
}

export function useAppData({ keep = false }: { keep?: boolean } = {}) {
  const settings = useSettings(), health = useHealth();
  const live = useLiveSidebar({ on: health.health?.kind === 'ready', keep }, health.attempt, health.onTrouble, health.onFine);
  const ready = health.health?.kind === 'ready';
  const inbox = useInbox(ready);
  const runner = health.health?.kind === 'ready' ? health.health.runner : UNKNOWN;
  const answered = useAnswered(live.sidebar, inbox.cards);
  const name = shownName(settings.view.kageName), mark = logoName(settings.view.kageName);
  const sidebar = useMemo(() => live.sidebar && titled(live.sidebar, name), [live.sidebar, name]);
  const manage = useManage(), connected = useSyncExternalStore(watchOnline, online);
  const talk = useTalk();
  holdReload(Boolean(talk.view));
  return { settings, link: phoneLink(health.health, connected), ...health, ...live, sidebar, name, mark, ready, inbox, runner, ...answered, manage, talk };
}

export type AppData = ReturnType<typeof useAppData>;
