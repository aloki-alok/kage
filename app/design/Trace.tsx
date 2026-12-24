import { useName } from './named.ts';
import { traceLines } from './trace.ts';
import styles from './Trace.module.css';

export function Trace({ steps, now }: { steps: readonly string[]; now?: number }) {
  return (
    <div className={styles.trace} role="list" aria-label={`What ${useName()} did`}>
      {traceLines(steps).map((line, i) => <span key={i} role="listitem" className={styles.line} data-now={i === now || undefined} title={line}>{line}</span>)}
    </div>
  );
}
