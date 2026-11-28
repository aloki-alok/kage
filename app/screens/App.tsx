import { useCallback, useEffect, useState } from 'react';
import { Shell } from '../design/Shell.tsx';
import { Kbd } from '../design/Button.tsx';
import { Banner, EmptyState, Skeleton } from '../design/Feedback.tsx';
import { fetchHealth, type Health } from '../hub-client/health.ts';
import { openLive } from '../hub-client/live.ts';
import { MAIN_ROW, readSidebar, type Sidebar } from '../hub-client/sidebar.ts';
import { SidebarNav } from './SidebarNav.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import { NewChat } from './NewChat.tsx';
import { IconButton } from '../design/Button.tsx';
import { Icon } from '../design/Icon.tsx';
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
      return <EmptyState glyph="hi" lead="Open Kage from your terminal">Run <Kbd>kage app</Kbd> on this Mac. It opens this page signed in.</EmptyState>;
    case 'hub-down':
    case 'closed':
      return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>{BANNERS[health.kind]}</Banner></div>;
    case 'failed':
      return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>Kage answered with an error ({health.status}). Its log is in kage logs.</Banner></div>;
    case 'ready':
      return <EmptyState glyph="hi" lead="Kage is running">Pick a chat on the left to read it and talk to Kage.</EmptyState>;
  }
}

const EMPTY: Sidebar = { pinned: MAIN_ROW, needs: [], chats: [], jobs: [], kagelets: [], connectors: [] };

function useLiveSidebar(on: boolean): Sidebar | undefined {
  const [answers, setAnswers] = useState<Map<string, unknown>>(new Map());
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    const close = openLive(answer => {
      const type = typeof answer === 'object' && answer !== null ? (answer as { type?: unknown }).type : undefined;
      if (typeof type !== 'string') return;
      setAnswers(before => new Map(before).set(type, answer));
      setNow(Date.now());
    });
    return () => { clearInterval(tick); close(); };
  }, [on]);
  if (!on || !answers.size) return undefined;
  return [...answers.values()].reduce<Sidebar>((sidebar, answer) => readSidebar(sidebar, answer, now), EMPTY);
}

function useNewChatKey(on: boolean, start: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'n' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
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
  const sidebar = useLiveSidebar(health?.kind === 'ready');
  const [openKey, setOpenKey] = useState<string>();
  const [composing, setComposing] = useState(false);
  const [started, setStarted] = useState<SideRow>();
  const ready = health?.kind === 'ready';
  const compose = useCallback(() => { setComposing(true); setOpenKey(undefined); }, []);
  useNewChatKey(ready, compose);

  const listed = sidebar && [sidebar.pinned, ...sidebar.chats.flatMap(group => group.rows)].find(row => row.key === openKey);
  const chat = listed ?? (started?.key === openKey ? started : undefined);
  const open = (key: string) => { setComposing(false); setOpenKey(key); };
  const nav = sidebar && <SidebarNav sidebar={sidebar} selected={composing ? undefined : openKey} onSelect={open} />;
  const tools = ready && <IconButton label="New chat (⌘N)" onClick={compose}><Icon name="edit" /></IconButton>;

  if (ready && composing) return <NewChat nav={nav} tools={tools} onStarted={(key, title) => { setStarted({ key, title, mark: 'work', meta: 'Mac · now' }); open(key); }} />;
  if (ready && chat) return <ChatScreen nav={nav} tools={tools} chat={chat} working={chat.mark === 'work'} />;
  return (
    <Shell nav={nav} title="Kage" tools={tools}>
      <Body health={health} checking={checking} onRetry={check} />
    </Shell>
  );
}
