import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_STREAMED } from '../../src/core/app-contract.ts';
import { notify, setBadge } from '../host/alerts.ts';
import { alertsBetween, badgeCount } from '../hub-client/alerts.ts';
import { Shell } from '../design/Shell.tsx';
import { Kbd } from '../design/Button.tsx';
import { Banner, EmptyState, Skeleton } from '../design/Feedback.tsx';
import { fetchHealth, type Health } from '../hub-client/health.ts';
import { openLive } from '../hub-client/live.ts';
import { MAIN_ROW, readSidebar, rowId, type Sidebar } from '../hub-client/sidebar.ts';
import { ConnectorsFoot, SidebarNav, type Home } from './SidebarNav.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import { useInbox } from './useInbox.ts';
import { NewChat } from './NewChat.tsx';
import { Connectors } from './Connectors.tsx';
import { Decide, useDecisions } from './Decide.tsx';
import type { SideRow } from '../hub-client/sidebar.ts';
import styles from './App.module.css';

const BANNERS: Record<'hub-down' | 'closed', string> = {
  'hub-down': 'Kage is not running on this Mac. Start it with kage start, then try again.',
  closed: 'The app stopped. Run kage app in your terminal to open it again.',
};

function Body({ health, checking, onRetry }: { health: Health | undefined; checking: boolean; onRetry: () => void }) {
  if (!health) return <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  switch (health.kind) {
    case 'signed-out':
      return <EmptyState glyph="hi" lead="Open Kage from your terminal">Run <Kbd>kage app</Kbd> on this Mac.</EmptyState>;
    case 'hub-down':
    case 'closed':
      return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>{BANNERS[health.kind]}</Banner></div>;
    case 'failed':
      return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>Something went wrong ({health.status}). Try again, or run kage logs to see why.</Banner></div>;
    case 'ready':
      return <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  }
}

const EMPTY: Sidebar = { pinned: MAIN_ROW, needs: [], chats: [], known: [], jobs: [], kagelets: [], connectors: [] };

function homeStatus(sidebar: Sidebar, cards: number): Home {
  const waiting = cards + sidebar.needs.length, working = sidebar.pinned.mark === 'work';
  const wait = waiting ? `${waiting} need${waiting === 1 ? 's' : ''} you` : '';
  return { working, urgent: waiting > 0, status: working ? ['Working', wait].filter(Boolean).join(' · ') : wait || 'All quiet' };
}

function freshRow(sidebar: Sidebar, row: SideRow): SideRow {
  const id = rowId(row);
  const lists = [[sidebar.pinned], sidebar.needs, ...sidebar.chats.map(g => g.rows), sidebar.jobs, sidebar.kagelets];
  return lists.flat().find(r => rowId(r) === id) ?? row;
}

function useLiveSidebar(on: boolean): { sidebar?: Sidebar; complete: boolean } {
  const [answers, setAnswers] = useState<Map<string, unknown>>(new Map());
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    const close = openLive(answer => {
      const type = typeof answer === 'object' && answer !== null ? (answer as { type?: unknown }).type : undefined;
      if (typeof type !== 'string' || (answer as { error?: unknown }).error !== undefined) return;
      setAnswers(before => new Map(before).set(type, answer));
      setNow(Date.now());
    });
    return () => { clearInterval(tick); close(); };
  }, [on]);
  if (!on || !answers.size) return { complete: false };
  const sidebar = [...answers.values()].reduce<Sidebar>((s, answer) => readSidebar(s, answer, now), EMPTY);
  return { sidebar, complete: APP_STREAMED.every(t => answers.has(t)) };
}

function useAlerts(sidebar: Sidebar | undefined, complete: boolean, cards: number) {
  const seen = useRef<Sidebar>(undefined);
  useEffect(() => {
    if (!sidebar || !complete) return;
    for (const a of alertsBetween(seen.current, sidebar)) notify(a.title, a.body);
    seen.current = sidebar;
  }, [sidebar, complete]);
  const count = badgeCount(sidebar, cards);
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

export function App() {
  const [health, setHealth] = useState<Health>();
  const [checking, setChecking] = useState(false);
  const check = useCallback(() => {
    setChecking(true);
    fetchHealth().then(setHealth).finally(() => setChecking(false));
  }, []);
  useEffect(check, [check]);
  const { sidebar, complete } = useLiveSidebar(health?.kind === 'ready');
  const { cards, notes, names, answered } = useInbox(health?.kind === 'ready');
  useAlerts(sidebar, complete, cards.length);
  const [openRow, setOpenRow] = useState<SideRow>();
  const [view, setView] = useState<'row' | 'new' | 'connectors' | 'decide'>('row');
  const ready = health?.kind === 'ready';
  const decisions = useDecisions(sidebar, cards);
  const compose = useCallback(() => { setView('new'); setOpenRow(undefined); }, []);
  useNewChatKey(ready, compose);

  const row = sidebar && (openRow ? freshRow(sidebar, openRow) : sidebar.pinned);
  const openChat = (next: SideRow) => { setView('row'); setOpenRow(next); };
  const decide = (at?: string) => { setView('decide'); decisions.goTo(at); };
  const open = (next: SideRow) => (next.kind === 'needs' ? decide(rowId(next)) : openChat(next));
  const nav = sidebar && <SidebarNav sidebar={sidebar} home={homeStatus(sidebar, cards.length)} selected={view === 'decide' ? decisions.current?.id : view !== 'row' || !row ? undefined : rowId(row)} composing={view === 'new'} onNew={ready ? compose : undefined} onSelect={open} />;
  const navFoot = sidebar && <ConnectorsFoot rows={sidebar.connectors} selected={view === 'connectors'} onOpen={() => setView('connectors')} />;

  const places = sidebar ? [...sidebar.chats.flatMap(group => group.rows), ...sidebar.kagelets, ...sidebar.jobs] : [];
  const placeOf = (key: string) => places.find(r => r.key === key || r.opens?.includes(key))?.title;
  if (ready && view === 'connectors') return <Connectors nav={nav} navFoot={navFoot} />;
  if (ready && view === 'decide') return <Decide nav={nav} navFoot={navFoot} decisions={decisions} placeOf={placeOf} onCardAnswered={answered} onOpenChat={openChat} />;
  if (ready && view === 'new') return <NewChat nav={nav} navFoot={navFoot} sidebar={sidebar} approvals={cards.length} onOpen={open} onDecide={() => decide()} onStarted={(key, title) => open({ kind: 'chat', key, title, mark: 'work', meta: 'now', opens: [key] })} />;
  if (ready && row && sidebar) return <ChatScreen nav={nav} navFoot={navFoot} row={row} sidebar={sidebar} cards={{ all: cards, placeOf, answered }} notes={notes} names={names} onOpen={open} />;
  return (
    <Shell nav={nav} navFoot={navFoot} title="Kage">
      <Body health={health} checking={checking} onRetry={check} />
    </Shell>
  );
}
