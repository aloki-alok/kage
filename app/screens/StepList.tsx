import { useState } from 'react';
import type { WorkStep } from '../hub-client/chat.ts';
import { Button } from '../design/Button.tsx';
import { stepRows } from './step-rows.ts';
import styles from './App.module.css';

export function StepList({ steps }: { steps: readonly WorkStep[] }) {
  const [all, setAll] = useState(false);
  const { rows, hidden } = stepRows(steps, all);
  return (
    <div className={styles.stepRows}>
      {hidden > 0 && <Button tone="quiet" size="small" onClick={() => setAll(true)}>Show all {steps.length} steps</Button>}
      {rows.map(row => (
        <div key={row.id} className={styles.stepRow}>
          <span>{row.title}</span>
          {row.output && <pre className={row.failed ? styles.stepFailed : undefined}>{row.output}</pre>}
        </div>
      ))}
    </div>
  );
}
