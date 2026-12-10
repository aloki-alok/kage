import { RUN_CELLS, describeRuns, parseRuns } from './runs.ts';
import styles from './RunsStrip.module.css';

export function RunsStrip({ runs, size = 'small' }: { runs: string; size?: 'small' | 'large' }) {
  const cells = parseRuns(runs);
  return (
    <span className={styles.strip} data-size={size} role="img" aria-label={describeRuns(cells)} data-cells={RUN_CELLS}>
      {cells.map((cell, i) => <b key={i} data-run={cell} aria-hidden>■</b>)}
    </span>
  );
}
