import { Button } from '../design/Button.tsx';
import styles from './App.module.css';

export const FIRST_JOB = 'What can you do for me? Give me three things to try.';

export function FirstJob({ name, onSend }: { name: string; onSend: (text: string) => void }) {
  return (
    <div className={styles.first}>
      <span>No messages yet. Give {name} its first job.</span>
      <Button tone="primary" onClick={() => onSend(FIRST_JOB)}>{FIRST_JOB}</Button>
    </div>
  );
}
