import { NewChat } from './NewChat.tsx';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { APP_STREAMED, type AppCard } from '../../src/core/app-contract.ts';
import { notificationChat, notify, setBadge } from '../host/alerts.ts';
import { alertBaseline, alertsBetween, badgeCount, noteAlert, runnerAlert } from '../hub-client/alerts.ts';
import { PaneSizesContext, Shell, type PaneSizes } from '../design/Shell.tsx';
import { PANEL, SIDE, savedWidth } from '../design/resize.ts';
import { Kbd } from '../design/Button.tsx';
import { Banner, EmptyState, Skeleton } from '../design/Feedback.tsx';
import { CommandChip } from '../design/CommandChip.tsx';
import { DownState, PlaceholderRows } from '../design/DownState.tsx';
import { copyText } from '../host/prefs.ts';
import { fetchHealth, type Health, type Runner } from '../hub-client/health.ts';
import { openLive } from '../hub-client/live.ts';
import { MAIN_ROW, nextWait, readSidebar, rowId, waitRow, waitingSidebar, waitsOf, type Sidebar, type Wait } from '../hub-client/sidebar.ts';
import type { Note } from '../hub-client/chat.ts';
import { sideParts, useNavState, type Home } from './SidebarNav.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import { Palette } from './Palette.tsx';
import { useInbox } from './useInbox.ts';
import { Connectors } from './Connectors.tsx';
import { FirstRun } from './FirstRun.tsx';
import { useManage } from './useManage.ts';
import { Toasts } from '../design/Overlays.tsx';
import { ALERT_PREVIEWS, readPref, writePref } from '../host/prefs.ts';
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
const EMPTY: Sidebar = { pinned: MAIN_ROW, needs: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [], archived: [] };

function homeStatus(sidebar: Sidebar, waiting: number): Home {
  const busy = (r: SideRow) => r.mark === 'work' || r.mark === 'queued' || r.mark === 'held';
  const working = sidebar.chats.flatMap(g => g.rows).filter(busy).length + sidebar.jobs.filter(busy).length + sidebar.kagelets.filter(busy).length;
  return { working: working + (busy(sidebar.pinned) ? 1 : 0), waiting };
}

function findRow(sidebar: Sidebar, id: string | undefined): SideRow | undefined {
  if (!id) return undefined;
  const lists = [[sidebar.pinned], sidebar.needs, ...sidebar.chats.map(g => g.rows), sidebar.jobs, sidebar.kagelets];
  return lists.flat().find(r => rowId(r) === id);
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

function useAlerts(sidebar: Sidebar | undefined, complete: boolean, cards: AppCard[] | undefined, notes: Note[] | undefined, waits: number, notifyOn: boolean, runner: Runner, visibleKey: string) {
  const seen = useRef<Sidebar>(undefined);
  const seenCards = useRef<AppCard[]>(undefined);
  const seenNotes = useRef<Note[]>(undefined);
  const ran = useRef<Runner>(undefined);
  useEffect(() => {
    if (!sidebar || !complete) return;
    if (notifyOn) {
      const previews = readPref(ALERT_PREVIEWS) === 'on';
      const alerts = alertsBetween(seen.current, sidebar, seenCards.current, cards, previews);
      const note = notes && noteAlert(seenNotes.current, notes, previews);
      if (note && !sidebar.pinned.muted && !alerts.some(a => a.key === note.key)) alerts.push(note);
      for (const a of alerts) notify(a.title, a.body, a.key, visibleKey);
    }
    seenNotes.current = notes;
    seen.current = alertBaseline(seen.current, sidebar);
    seenCards.current = cards;
  }, [sidebar, complete, cards, notes, notifyOn, visibleKey]);
  useEffect(() => {
    if (runner.state === 'unknown') return;
    const a = runnerAlert(ran.current, runner);
    if (notifyOn && a) notify(a.title, a.body);
    ran.current = runner;
  }, [runner, notifyOn]);
  const count = badgeCount(waits, runner);
  useEffect(() => setBadge(count), [count]);
}

function usePaneSizes(): PaneSizes {
  const [sizes, setSizes] = useState(() => ({ side: savedWidth(SIDE, readPref('kage.side-w')), panel: savedWidth(PANEL, readPref('kage.panel-w')) }));
  const set = useCallback((which: 'side' | 'panel', px: number | undefined) => {
    setSizes(now => ({ ...now, [which]: px ?? (which === 'side' ? SIDE : PANEL).fallback }));
    writePref(`kage.${which}-w`, px === undefined ? undefined : String(px));
  }, []);
  return useMemo(() => ({ ...sizes, set }), [sizes, set]);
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
    if (!health) return;
    const again = setInterval(health.kind === 'ready' ? () => void fetchHealth().then(next => setHealth(next)) : check, health.kind === 'ready' ? READY_RECHECK_MS : DOWN_RECHECK_MS);
    return () => clearInterval(again);
  }, [health?.kind, check]);
  return { health, checking, trouble, check, onTrouble, onFine, retry, attempt };
}

function useKeyboardNav(raw: Sidebar | undefined, cards: AppCard[], row: SideRow | undefined, open: (row: SideRow) => void, openPalette: () => void, newChat: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || document.querySelector('[role="dialog"]')) return;
      if (event.metaKey && event.key.toLowerCase() === 'n' && !event.shiftKey) {
        event.preventDefault();
        newChat();
        return;
      }
      if (event.metaKey && event.key.toLowerCase() === 'k' && !event.shiftKey) {
        event.preventDefault();
        openPalette();
        return;
      }
      if (!(event.metaKey && event.key.toLowerCase() === 'j') || event.shiftKey || !raw) return;
      event.preventDefault();
      const target = waitRow(nextWait(waitsOf(raw, raw.needs, cards), row ? rowId(row) : undefined));
      if (target) open(target);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [raw, cards, row, open, openPalette, newChat]);
}

function useSettingsShortcut(openSettings: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!document.querySelector('[role="dialog"]') && event.metaKey && event.key === ',' && !event.shiftKey && !event.altKey) { event.preventDefault(); openSettings(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openSettings]);
}

function useSidebarVisibility(view: string) {
  const [hidden, setHidden] = useState(() => matchMedia('(max-width: 640px)').matches || readPref('kage.side') === 'hidden');
  useEffect(() => {
    const mobile = matchMedia('(max-width: 640px)');
    const reset = () => setHidden(mobile.matches || readPref('kage.side') === 'hidden');
    if (mobile.matches) setHidden(true);
    mobile.addEventListener('change', reset);
    return () => mobile.removeEventListener('change', reset);
  }, [view]);
  return [hidden, setHidden] as const;
}

function useChatOpener(sidebar: Sidebar | undefined, waits: readonly Wait[], open: (row: SideRow) => void) {
  const [pending, setPending] = useState<string>();
  useEffect(() => {
    const host = window as { kageOpenChat?: (key: string) => void };
    let waiting = true;
    host.kageOpenChat = key => { waiting = false; setPending(key); };
    void notificationChat().then(key => { if (waiting && key) setPending(key); });
    return () => { waiting = false; delete host.kageOpenChat; };
  }, []);
  useEffect(() => {
    if (!sidebar || !pending) return;
    const target = waitRow(waits.find(w => w.key === pending)) ?? [sidebar.pinned, ...sidebar.chats.flatMap(g => g.rows), ...sidebar.jobs, ...sidebar.kagelets, ...sidebar.archived].find(r => r.key === pending || r.opens?.includes(pending));
    if (!target) return;
    open(target);
    setPending(undefined);
    void notificationChat(pending);
  }, [sidebar, waits, open, pending]);
}

function useSelectedRow(sidebar: Sidebar | undefined, complete: boolean) {
  const [openRow, setOpenRow] = useState<SideRow & { opening?: true }>();
  const [openParam] = useState(() => new URLSearchParams(location.search).get('open') ?? undefined), remembered = sidebar ? findRow(sidebar, openParam ?? readPref('kage.open')) : undefined;
  useEffect(() => {
    if (!openParam || !remembered || openRow) return;
    setOpenRow(remembered);
    writePref('kage.open', rowId(remembered));
    const url = new URL(location.href);
    url.searchParams.delete('open');
    history.replaceState(null, '', `${url.pathname}${url.search}`);
  }, [openParam, remembered, openRow]);
  const liveRow = openRow && sidebar ? findRow(sidebar, rowId(openRow)) : undefined;
  const pendingChat = openRow?.opening;
  useEffect(() => {
    if (pendingChat && liveRow) setOpenRow(liveRow);
  }, [pendingChat, liveRow]);
  const row = sidebar && (liveRow ?? (openRow && (!complete || pendingChat) ? freshRow(sidebar, openRow) : remembered ?? sidebar.pinned));
  return { row, setOpenRow };
}

export function App() {
  const settings = useSettings(), { health, checking, trouble, check, onTrouble, onFine, retry, attempt } = useHealth();
  const { sidebar: raw, complete } = useLiveSidebar(health?.kind === 'ready', attempt, onTrouble, onFine);
  const { cards: inboxCards, notes, names, answered } = useInbox(health?.kind === 'ready');
  const runner = health?.kind === 'ready' ? health.runner : UNKNOWN;
  const cards = inboxCards ?? [];
  const waits = raw ? waitsOf(raw, raw.needs, cards) : [];
  const sidebar = raw && waitingSidebar(raw, cards);
  const [view, setView] = useState<'row' | 'connectors' | 'settings'>('row');
  const ready = health?.kind === 'ready';
  const [openedChat] = useState(() => new URLSearchParams(location.search).has('open'));
  const [welcome, setWelcome] = useState<'preview' | 'review' | 'setup' | 'closed' | undefined>(() => new URLSearchParams(location.search).get('first-run') === 'preview' ? 'preview' : undefined);
  const [sideHidden, setSideHidden] = useSidebarVisibility(view);
  const setHidden = (hidden: boolean) => { setSideHidden(hidden); if (!matchMedia('(max-width: 640px)').matches) writePref('kage.side', hidden ? 'hidden' : 'shown'); };
  const nav = useNavState(), [paletteOpen, setPaletteOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const newChat = () => { if (!showWelcome && ready) setCreating(true); };
  const panes = usePaneSizes();
  const manage = useManage();

  const { row, setOpenRow } = useSelectedRow(sidebar, complete);
  const open = (next: SideRow & { opening?: true }) => { if (matchMedia('(max-width: 640px)').matches) setSideHidden(true); setView('row'); setOpenRow(next); writePref('kage.open', rowId(next)); };
  const showWelcome = welcome !== 'closed' && (welcome || (settings.loaded && !settings.loadFailed && !readPref('kage.welcomed') && !openedChat));
  useAlerts(raw, complete, inboxCards, notes, waits.length, settings.loaded && !settings.loadFailed && settings.view.notifications, runner, view === 'row' && !showWelcome && !creating ? row?.key ?? '' : '');
  function closeWelcome(key?: string, held?: boolean, later = false) {
    setWelcome('closed');
    if (!later && (!welcome || welcome === 'setup')) {
      writePref('kage.welcomed', '1');
      void settings.retry();
    }
    if (welcome === 'preview') history.replaceState(null, '', location.pathname);
    if (key) open({ kind: 'chat', key, opening: true, title: 'Private chat', connector: 'mac', mark: held ? 'held' : 'queued', meta: '' });
  }
  useKeyboardNav(raw, cards, row, open, () => setPaletteOpen(true), newChat);
  useChatOpener(sidebar, waits, target => {
    setWelcome('closed');
    open(target);
  });
  useSettingsShortcut(() => setView('settings'));
  const side = sidebar ? sideParts({
    nav, sidebar, onNew: newChat, home: homeStatus(sidebar, waits.length), complete, awayLabel: settings.view.away.on ? 'Away' : undefined, selected: view !== 'row' || !row ? undefined : rowId(row),
    onSelect: open, onConnectors: () => setView('connectors'),
    ownerName: settings.view.ownerName, onSettings: () => setView('settings'), manage, hidden: sideHidden, onShow: () => setHidden(false), onCollapse: () => setHidden(true),
  }) : { body: undefined };

  const hubOffline = health?.kind === 'signed-out' ? 'The app is signed out. Run kage app in your terminal to sign in again.' : health?.kind === 'closed' ? 'The app stopped. Run kage app in your terminal to open it again.' : undefined;
  const screen = (): ReactNode => {
  if (showWelcome) return <FirstRun initial={welcome === 'preview' ? undefined : settings.view} preview={welcome === 'preview'} review={welcome === 'review'} onDone={closeWelcome} />;
  if (ready && view === 'connectors') return <Connectors side={side} settings={settings} />;
  if (ready && view === 'settings') return <Settings side={side} settings={settings} runner={runner} checking={checking} onCheck={check} onWelcome={setWelcome} />;
  if (row && sidebar) return <ChatScreen side={side} manage={manage} row={row} sidebar={sidebar} asks={raw?.needs ?? []} cards={cards} notes={notes ?? []} names={names} onOpen={open} onAnswered={answered} onConnectors={() => setView('connectors')} runnerFix={runner.state === 'failing' ? runner.fix : undefined} hubOffline={hubOffline} />;
  return (
    <Shell side={side.body === undefined ? { body: <PlaceholderRows /> } : side} title="Kage">
      <Body health={health} trouble={trouble} checking={checking} onRetry={retry} />
    </Shell>
  );
  };
  return <PaneSizesContext.Provider value={panes}>{screen()}<NewChat show={creating} close={() => setCreating(false)} started={(key, held) => open({ kind: 'chat', key, opening: true, title: 'Private chat', connector: 'mac', mark: held ? 'held' : 'queued', meta: '' })} />{sidebar && <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} sidebar={sidebar} waits={waits} current={row} onOpen={open} onNextWaiting={() => { const t = waitRow(nextWait(waits, row ? rowId(row) : undefined)); if (t) open(t); }} onNewChat={newChat} onConnectors={() => setView('connectors')} onSettings={() => setView('settings')} onMarkUnread={r => writePref(`kage.seen.${r.key}`, '0')} />}<Toasts items={manage.toasts} onDismiss={manage.dismiss} /></PaneSizesContext.Provider>;
}
