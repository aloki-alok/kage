import { NewChat } from './NewChat.tsx';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { APP_STREAMED, MAIN_CHAT, type AppCard, type AppOrder } from '../../src/core/app-contract.ts';
import { notificationChat, notify, setBadge } from '../host/alerts.ts';
import { alertBaseline, alertsBetween, badgeCount, noteAlert, runnerAlert } from '../hub-client/alerts.ts';
import { noticePlan } from '../hub-client/notify-plan.ts';
import { Shell } from '../design/Shell.tsx';
import { Kbd } from '../design/Button.tsx';
import { Banner, EmptyState, Skeleton } from '../design/Feedback.tsx';
import { CommandChip } from '../design/CommandChip.tsx';
import { DownState } from '../design/DownState.tsx';
import { copyText } from '../host/prefs.ts';
import { fetchHealth, type Health, type Runner } from '../hub-client/health.ts';
import { holdReload, openLive } from '../hub-client/live.ts';
import { MAIN_ROW, chatKeyOf, nextWait, readSidebar, rowId, waitRow, waitsOf, type Sidebar, type Wait } from '../hub-client/sidebar.ts';
import type { Note } from '../hub-client/chat.ts';
import { sideParts } from './SidebarNav.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import { Palette } from './Palette.tsx';
import { useInbox } from './useInbox.ts';
import { Connectors } from './Connectors.tsx';
import { FirstRun } from './FirstRun.tsx';
import { useManage } from './useManage.ts';
import { Toasts } from '../design/Overlays.tsx';
import { ALERT_PREVIEWS, readPref, writePref } from '../host/prefs.ts';
import { Settings, type Section } from './Settings.tsx';
import { useSettings } from './useSettings.ts';
import { TalkOptions } from './TalkOptions.tsx';
import { useTalkDock } from './TalkDock.tsx';
import { useOrders } from './useOrders.ts';
import { useTalk } from './useTalk.ts';
import type { SideRow } from '../hub-client/sidebar.ts';
import { commandKey, onMac } from '../host/keys.ts';
import { useSideLayout } from './useSideLayout.ts';
import styles from './App.module.css';
import { APP_GONE, SIGNED_OUT, wentWrong } from '../hub-client/words.ts';
import { StartKage } from './StartKage.tsx';

export function Body({ health, trouble, checking, onRetry }: { health: Health | undefined; trouble?: string; checking: boolean; onRetry: () => void }) {
  if (!health) return <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  switch (health.kind) {
    case 'signed-out':
      return <EmptyState glyph="hi" lead="Open Kage again">Quit the Kage app and open it. In a browser, run <Kbd>kage app</Kbd>.</EmptyState>;
    case 'hub-down':
    case 'closed':
      return health.kind === 'hub-down'
        ? <DownState title="Kage isn't running" line="Your chats are saved. Press Start Kage to carry on." chip={<StartKage onStarted={onRetry} />} checking={checking} onRetry={onRetry} />
        : <DownState title="Kage stopped" line="Quit the Kage app and open it again. In a browser, run this in Terminal." chip={<CommandChip command="kage app" copy={copyText} />} checking={checking} onRetry={onRetry} />;
    case 'failed':
      return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>{wentWrong(health.status)}</Banner></div>;
    case 'ready':
      if (trouble) return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>{trouble}. Kage keeps trying.</Banner></div>;
      return <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  }
}

const TROUBLE_RECHECK_MS = 5_000;
const DOWN_RECHECK_MS = 4_000;
const READY_RECHECK_MS = 15_000;
const UNKNOWN: Runner = { state: 'unknown' };
const EMPTY: Sidebar = { pinned: MAIN_ROW, needs: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [], archived: [] };

function findRow(sidebar: Sidebar, id: string | undefined): SideRow | undefined {
  if (!id) return undefined;
  const lists = [[sidebar.pinned], sidebar.needs, ...sidebar.chats.map(g => g.rows), sidebar.jobs, sidebar.kagelets];
  return lists.flat().find(r => rowId(r) === id);
}

const rowWithKey = (sidebar: Sidebar, key: string) => [sidebar.pinned, ...sidebar.chats.flatMap(g => g.rows), ...sidebar.jobs, ...sidebar.kagelets, ...sidebar.archived].find(r => r.key === key || r.opens?.includes(key));

function freshRow(sidebar: Sidebar, row: SideRow): SideRow {
  const id = rowId(row);
  const lists = [[sidebar.pinned], sidebar.needs, ...sidebar.chats.map(g => g.rows), sidebar.jobs, sidebar.kagelets];
  return lists.flat().find(r => rowId(r) === id) ?? row;
}

function useLiveSidebar(on: boolean, attempt: number, onTrouble: (why: string) => void, onFine: () => void): { sidebar?: Sidebar; orders?: AppOrder[]; complete: boolean } {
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
  if (!on || !answers.size) return { complete: false };
  const { orders } = (answers.get('threads') ?? {}) as { orders?: AppOrder[] };
  return { sidebar, ...orders && { orders }, complete: APP_STREAMED.every(t => answers.has(t)) };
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
      const alerts = alertsBetween(seen.current, sidebar, seenCards.current, cards);
      const note = notes && noteAlert(seenNotes.current, notes);
      if (note && !sidebar.pinned.muted && !alerts.some(a => 'key' in a && a.key === note.key)) alerts.push(note);
      for (const a of alerts) notify(noticePlan(a, previews), visibleKey);
    }
    seenNotes.current = notes;
    seen.current = alertBaseline(seen.current, sidebar);
    seenCards.current = cards;
  }, [sidebar, complete, cards, notes, notifyOn, visibleKey]);
  useEffect(() => {
    if (runner.state === 'unknown') return;
    const a = runnerAlert(ran.current, runner);
    if (notifyOn && a) notify(noticePlan(a));
    ran.current = runner;
  }, [runner, notifyOn]);
  const count = badgeCount(waits, runner);
  useEffect(() => setBadge(count), [count]);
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
      if (commandKey(event, 'k', onMac(navigator))) {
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
    const target = waitRow(waits.find(w => w.key === pending)) ?? rowWithKey(sidebar, pending);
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

function usePage() {
  const [view, setView] = useState<'row' | 'connectors' | 'settings'>('row'), [section, setSection] = useState<Section>('you');
  const openSettings = (at: Section = 'you') => { setSection(at); setView('settings'); };
  return { view, setView, section, setSection, openSettings };
}

export function App() {
  const settings = useSettings(), { health, checking, trouble, check, onTrouble, onFine, retry, attempt } = useHealth();
  const { sidebar: raw, orders, complete } = useLiveSidebar(health?.kind === 'ready', attempt, onTrouble, onFine);
  const { cards: inboxCards, notes, names, answered } = useInbox(health?.kind === 'ready');
  const runner = health?.kind === 'ready' ? health.runner : UNKNOWN;
  const cards = inboxCards ?? [];
  const waits = raw ? waitsOf(raw, raw.needs, cards) : [];
  const sidebar = raw;
  const { view, setView, section, setSection, openSettings } = usePage();
  const ready = health?.kind === 'ready';
  const [openedChat] = useState(() => new URLSearchParams(location.search).has('open'));
  const [welcome, setWelcome] = useState<'preview' | 'review' | 'setup' | 'closed' | undefined>(() => new URLSearchParams(location.search).get('first-run') === 'preview' ? 'preview' : undefined);
  const layout = useSideLayout(view);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const newChat = () => { if (showWelcome || !ready) return; layout.closeDrawer(); setCreating(true); };
  const manage = useManage();
  const talk = useTalk(); holdReload(Boolean(talk.view));

  const { row, setOpenRow } = useSelectedRow(sidebar, complete);
  const open = (next: SideRow & { opening?: true }) => { layout.closeDrawer(); setView('row'); setOpenRow(next); writePref('kage.open', rowId(next)); };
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
  useSettingsShortcut(() => openSettings());
  useOrders(orders, { openPage: page => page === 'connectors' ? setView('connectors') : openSettings(page), showList: layout.show });
  const side = sideParts({
    sidebar: sidebar ?? EMPTY, decisions: waits.length, complete: Boolean(sidebar) && complete, onNew: newChat, ...(ready && settings.view.talk.on && !talk.view && !showWelcome && { onTalk: () => talk.start(MAIN_CHAT, 'the main chat') }), onSearch: () => setPaletteOpen(true),
    awayLabel: settings.view.away.on ? 'Away' : undefined, selected: view !== 'row' || !row ? undefined : rowId(row), onSelect: open,
    ownerName: settings.view.ownerName, onSettings: () => openSettings(), hidden: layout.hidden, onShow: () => layout.setHidden(false), onHide: () => layout.setHidden(true), edge: layout.edge,
  });

  const hubOffline = health?.kind === 'signed-out' ? SIGNED_OUT : health?.kind === 'closed' ? APP_GONE : undefined;
  const { docked: talkBar, floating } = useTalkDock(talk, { options: <TalkOptions settings={settings} onAll={() => openSettings('voice')} />, name: sidebar?.pinned.title ?? settings.view.kageName, chat: view === 'row' && row && sidebar ? chatKeyOf(row, sidebar.known) : undefined, archived: (sidebar?.archived ?? []).map(r => chatKeyOf(r, sidebar?.known ?? [])), mustEnd: Boolean(showWelcome) || (settings.loaded && !settings.loadFailed && !settings.view.talk.on), onBack: key => { const to = sidebar && rowWithKey(sidebar, key); if (to) open(to); } });
  const screen = (): ReactNode => {
  if (showWelcome) return <FirstRun initial={welcome === 'preview' ? undefined : settings.view} preview={welcome === 'preview'} review={welcome === 'review'} onDone={closeWelcome} />;
  if (ready && view === 'connectors') return <Connectors side={side} talkBar={talkBar} settings={settings} />;
  if (ready && view === 'settings') return <Settings section={section} onSection={setSection} talkUsed={talk.view?.used} side={side} talkBar={talkBar} settings={settings} runner={runner} checking={checking} onCheck={check} onWelcome={setWelcome} />;
  if (row && sidebar) return <ChatScreen onStarted={retry} side={side} manage={manage} row={row} sidebar={sidebar} asks={raw?.needs ?? []} cards={cards} notes={notes ?? []} names={names} onOpen={open} onAnswered={answered} onConnectors={() => setView('connectors')} runnerFix={runner.state === 'failing' ? runner.fix : undefined} hubOffline={hubOffline} talkBar={talkBar} onTalk={settings.view.talk.on && !talk.view ? talk.start : undefined} />;
  return (
    <Shell side={side} composer={talkBar}>
      <Body health={health} trouble={trouble} checking={checking} onRetry={retry} />
    </Shell>
  );
  };
  return <>{screen()}{floating}<NewChat show={creating} close={() => setCreating(false)} started={(key, held) => open({ kind: 'chat', key, opening: true, title: 'Private chat', connector: 'mac', mark: held ? 'held' : 'queued', meta: '' })} />{sidebar && <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} sidebar={sidebar} waits={waits} current={row} onOpen={open} onNextWaiting={() => { const t = waitRow(nextWait(waits, row ? rowId(row) : undefined)); if (t) open(t); }} onNewChat={newChat} onConnectors={() => setView('connectors')} onSettings={() => openSettings()} onMarkUnread={r => writePref(`kage.seen.${r.key}`, '0')} />}<Toasts items={manage.toasts} onDismiss={manage.dismiss} /></>;
}
