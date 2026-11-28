import { useCallback, useEffect, useState } from 'react';
import { Shell } from '../design/Shell.tsx';
import { Kbd } from '../design/Button.tsx';
import { Banner, EmptyState, Skeleton } from '../design/Feedback.tsx';
import { fetchHealth, type Health } from '../hub-client/health.ts';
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
      return <EmptyState glyph="hi" lead="Kage is running">Your chats and jobs show up here next.</EmptyState>;
  }
}

export function App() {
  const [health, setHealth] = useState<Health>();
  const [checking, setChecking] = useState(false);
  const check = useCallback(() => {
    setChecking(true);
    fetchHealth().then(setHealth).finally(() => setChecking(false));
  }, []);
  useEffect(check, [check]);

  return (
    <Shell nav={null} title="Kage">
      <Body health={health} checking={checking} onRetry={check} />
    </Shell>
  );
}
