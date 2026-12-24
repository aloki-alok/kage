import { Banner, EmptyState, Skeleton } from '../design/Feedback.tsx';
import { DownState } from '../design/DownState.tsx';
import type { Health } from '../hub-client/health.ts';
import { REOPEN, wentWrong } from '../hub-client/words.ts';
import { StartKage } from './StartKage.tsx';
import styles from './App.module.css';

export function Body({ health, trouble, checking, onRetry }: { health: Health | undefined; trouble?: string; checking: boolean; onRetry: () => void }) {
  if (!health) return <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  switch (health.kind) {
    case 'signed-out':
      return <EmptyState glyph="hi" lead="Open Kage again">{REOPEN}</EmptyState>;
    case 'hub-down':
    case 'closed':
      return health.kind === 'hub-down'
        ? <DownState title="Kage isn't running" line="Your chats are saved. Press Start Kage to carry on." chip={<StartKage onStarted={onRetry} />} checking={checking} onRetry={onRetry} />
        : <DownState title="Kage stopped" line={REOPEN} checking={checking} onRetry={onRetry} />;
    case 'failed':
      return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>{wentWrong(health.status)}</Banner></div>;
    case 'ready':
      if (trouble) return <div className={styles.banner}><Banner onRetry={onRetry} retrying={checking}>{trouble}. Kage keeps trying.</Banner></div>;
      return <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  }
}
