import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { APP_STREAMED } from '../../src/core/app-contract.ts';
import { notify, setBadge } from '../host/alerts.ts';
import { alertsBetween, badgeCount, ownerAlerts, runnerAlert } from '../hub-client/alerts.ts';
import { Shell } from '../design/Shell.tsx';
import { Kbd } from '../design/Button.tsx';
import { Banner, EmptyState, Skeleton } from '../design/Feedback.tsx';
import { CommandChip } from '../design/CommandChip.tsx';
import { DownState, PlaceholderRows } from '../design/DownState.tsx';
import { SideBrand } from '../design/Nav.tsx';
import { copyText } from '../host/prefs.ts';
import { claudeSignedOut, fetchHealth, type Health, type Runner } from '../hub-client/health.ts';
import { openLive } from '../hub-client/live.ts';
import { MAIN_ROW, readSidebar, rowId, type Sidebar } from '../hub-client/sidebar.ts';
import { sideParts, useNavState, type Home } from './SidebarNav.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import { useInbox } from './useInbox.ts';
import { NewChat } from './NewChat.tsx';
import { Connectors } from './Connectors.tsx';
import { Decide, useDecisions } from './Decide.tsx';
import { FirstRun } from './FirstRun.tsx';
import { InboxPane, type InboxTab } from './InboxPane.tsx';
import { useManage } from './useManage.ts';
import { Toasts } from '../design/Overlays.tsx';
import { readPref, writePref } from '../host/prefs.ts';
import { Settings } from './Settings.tsx';
import { useSettings } from './useSettings.ts';
import type { SideRow } from '../hub-client/sidebar.ts';
import styles from './App.module.css';

function Body({ health, trouble, checking, onRetry }: { health: Health | undefined; trouble?: string; checking: boolean; onRetry: () => void }) {
  if (!health) return <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  switch (health.kind) {
    case 'signed-out':
      return <EmptyState glyph="hi" lead="Open Kage from your terminal">Run <Kbd>kage app</Kbd> on this Mac.</EmptyState>;
    case 'hub-down':
    case 'closed':
      return health.kind === 'hub-down'
        ? <DownState title="Kage isn't running" line="Start it in Terminal, and this window picks it up on its own." chip={<CommandChip command="kage start" copy={copyText} />} checking={checking} onRetry={onRetry} />
        : <DownState title="Kage stopped" line="Run kage app in Terminal to open it again. This window picks it up on its own." chip={<CommandChip command="kage app" copy={copyText} />} checking={checking} onRetry={onRetry} />;
    case 'failed':
      return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>Something went wrong ({health.status}). Try again, or run kage logs to see why.</Banner></div>;
    case 'ready':
      if (trouble) return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>{trouble}. Try again, or run kage logs to see why.</Banner></div>;
      return <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  }
}

const TROUBLE_RECHECK_MS = 5_000;
const DOWN_RECHECK_MS = 4_000;
const READY_RECHECK_MS = 15_000;
const UNKNOWN: Runner = { state: 'unknown' };
const EMPTY: Sidebar = { pinned: MAIN_ROW, needs: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [], mine: [], archived: [] };

function homeStatus(sidebar: Sidebar, cards: number): Home {
  const working = sidebar.chats.find(g => g.title === 'Working')?.rows.length ?? 0;
  return { needs: cards + sidebar.needs.length, working: working + (sidebar.pinned.mark === 'work' ? 1 : 0) };
}

function freshRow(sidebar: Sidebar, row: SideRow): SideRow {
  const id = rowId(row);
  const lists = [[sidebar.pinned], sidebar.needs, ...sidebar.chats.map(g => g.rows), sidebar.jobs, sidebar.kagelets];
  return lists.flat().find(r => rowId(r) === id) ?? row;
}

function useLiveSidebar(on: boolean, attempt: number, onTrouble: (why: string) => void, onFine: () => void): { sidebar?: Sidebar; complete: boolean } {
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
  if (!on || !answers.size) return { complete: false };
  const sidebar = [...answers.values()].reduce<Sidebar>((s, answer) => readSidebar(s, answer, now), EMPTY);
  return { sidebar, complete: APP_STREAMED.every(t => answers.has(t)) };
}

function useAlerts(sidebar: Sidebar | undefined, complete: boolean, cards: number, runner: Runner) {
  const seen = useRef<Sidebar>(undefined);
  const ran = useRef<Runner>(undefined);
  useEffect(() => {
    if (!sidebar || !complete) return;
    for (const a of alertsBetween(seen.current, sidebar)) notify(a.title, a.body);
    seen.current = sidebar;
  }, [sidebar, complete]);
  useEffect(() => {
    if (runner.state === 'unknown') return;
    const a = runnerAlert(ran.current, runner);
    if (a) notify(a.title, a.body);
    ran.current = runner;
  }, [runner]);
  const count = badgeCount(sidebar, cards, runner);
  useEffect(() => setBadge(count), [count]);
}

function useNewChatKey(on: boolean, start: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'n' || !event.metaKey || event.shiftKey || event.altKey || document.querySelector('[role=dialog]')) return;
      event.preventDefault();
      start();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [on, start]);
}

function useHealth() {
  const [health, setHealth] = useState<Health>();
  const [checking, setChecking] = useState(false);
  const [trouble, setTrouble] = useState<string>();
  const check = useCallback(() => {
    setChecking(true);
    fetchHealth().then(setHealth).finally(() => setChecking(false));
  }, []);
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
    if (!health || health.kind === 'signed-out' || health.kind === 'failed') return;
    const again = setInterval(health.kind === 'ready' ? () => void fetchHealth().then(next => { if (next.kind === 'ready') setHealth(next); }) : check, health.kind === 'ready' ? READY_RECHECK_MS : DOWN_RECHECK_MS);
    return () => clearInterval(again);
  }, [health?.kind, check]);
  return { health, checking, trouble, check, onTrouble, onFine, retry, attempt };
}

export function App() {
  const settings = useSettings();
  const { health, checking, trouble, check, onTrouble, onFine, retry, attempt } = useHealth();
  const { sidebar, complete } = useLiveSidebar(health?.kind === 'ready', attempt, onTrouble, onFine);
  const { cards, notes, names, answered } = useInbox(health?.kind === 'ready');
  const runner = health?.kind === 'ready' ? health.runner : UNKNOWN;
  useAlerts(sidebar, complete, cards.length, runner);
  const [openRow, setOpenRow] = useState<SideRow>();
  const [view, setView] = useState<'row' | 'new' | 'connectors' | 'decide' | 'settings'>('row');
  const [inboxTab, setInboxTab] = useState<InboxTab>('needs');
  const ready = health?.kind === 'ready';
  const decisions = useDecisions(sidebar, cards);
  const compose = useCallback(() => { setView('new'); setOpenRow(undefined); }, []);
  const [welcome, setWelcome] = useState(() => new URLSearchParams(location.search).get('first-run') === 'preview');
  const closeWelcome = useCallback(() => { setWelcome(false); history.replaceState(null, '', location.pathname); }, []);
  const nav = useNavState();
  const manage = useManage();
  const [sideHidden, setSideHidden] = useState(() => readPref('kage.side') === 'hidden');
  const setHidden = (hidden: boolean) => { setSideHidden(hidden); writePref('kage.side', hidden ? 'hidden' : 'shown'); };
  useNewChatKey(ready, compose);

  const row = sidebar && (openRow ? freshRow(sidebar, openRow) : sidebar.pinned);
  const openChat = (next: SideRow) => { setView('row'); setOpenRow(next); };
  const decide = (at?: string) => { setView('decide'); decisions.goTo(at); };
  const open = (next: SideRow) => (next.kind === 'needs' ? decide(rowId(next)) : openChat(next));
  const alerts = sidebar ? ownerAlerts({ cards, needs: sidebar.needs, runner, notes }) : [];
  const places = sidebar ? [...sidebar.chats.flatMap(group => group.rows), ...sidebar.kagelets, ...sidebar.jobs] : [];
  const placeOf = (key: string) => places.find(r => r.key === key || r.opens?.includes(key))?.title;
  const inbox = <InboxPane alerts={alerts} tab={inboxTab} onTab={setInboxTab} cards={cards} placeOf={placeOf} onAnswered={answered} onDecide={decide} onSettings={() => setView('settings')} />;
  const side = sidebar ? sideParts({
    nav, sidebar, home: homeStatus(sidebar, cards.length), selected: view === 'decide' ? decisions.current?.id : view !== 'row' || !row ? undefined : rowId(row),
    composing: view === 'new', onNew: ready ? compose : undefined, onSelect: open, connectorsOpen: view === 'connectors', onConnectors: () => setView('connectors'),
    ownerName: settings.view.ownerName, settingsOpen: view === 'settings', onSettings: () => setView('settings'), inbox, manage, hidden: sideHidden, onShow: () => setHidden(false), onCollapse: () => setHidden(true),
  }) : { body: undefined };

  const screen = (): ReactNode => {
  if (welcome) return <FirstRun preview onDone={closeWelcome} />;
  if (ready && view === 'connectors') return <Connectors side={side} settings={settings} />;
  if (ready && view === 'settings') return <Settings side={side} settings={settings} runner={runner} checking={checking} onCheck={check} onWelcome={() => setWelcome(true)} />;
  if (ready && view === 'decide') return <Decide side={side} decisions={decisions} placeOf={placeOf} onCardAnswered={answered} onOpenChat={openChat} />;
  if (ready && view === 'new') return <NewChat side={side} signedOut={runner.state === 'failing' && claudeSignedOut(runner) ? { fix: runner.fix, checking, onRetry: check } : undefined} onStarted={(key, title) => open({ kind: 'chat', key, title, mark: 'work', meta: 'now', opens: [key] })} />;
  if (ready && row && sidebar) return <ChatScreen side={side} manage={manage} row={row} sidebar={sidebar} cards={cards} notes={notes} names={names} onOpen={open} />;
  return (
    <Shell side={side.body === undefined ? { brand: <SideBrand name="kage" />, body: <PlaceholderRows /> } : side} title="Kage">
      <Body health={health} trouble={trouble} checking={checking} onRetry={retry} />
    </Shell>
  );
  };
  return <>{screen()}<Toasts items={manage.toasts} onDismiss={manage.dismiss} /></>;
}
