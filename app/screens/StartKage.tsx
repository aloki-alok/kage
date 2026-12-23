import { useState } from 'react';
import { Button } from '../design/Button.tsx';
import { runKage } from '../hub-client/run.ts';
import styles from './Options.module.css';

export function StartKage({ onStarted }: { onStarted: () => void }) {
  const [busy, setBusy] = useState(false), [why, setWhy] = useState<string>();
  const start = async () => {
    setBusy(true);
    setWhy(undefined);
    const ran = await runKage('start');
    setBusy(false);
    if (ran.ok) onStarted();
    else setWhy(ran.lines.join(' '));
  };
  return <span className={styles.start}><Button tone="primary" size="small" busy={busy} onClick={() => void start()}>Start Kage</Button>{why && <span className={styles.bad} role="alert">{why}</span>}</span>;
}
