import { useState } from 'react';
import { Button } from './Button.tsx';
import styles from './CommandChip.module.css';

export function CommandChip({ command, copy }: { command: string; copy: (text: string) => Promise<boolean> }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.command}>
      <code>{command}</code>
      <Button size="small" tone="quiet" onClick={() => void copy(command).then(setCopied)}>{copied ? 'Copied' : 'Copy'}</Button>
    </div>
  );
}
