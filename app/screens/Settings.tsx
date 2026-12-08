import { Shell, type SideParts } from '../design/Shell.tsx';
import { Mark, type MarkKind } from '../design/Mark.tsx';
import { Button } from '../design/Button.tsx';
import type { Runner } from '../hub-client/health.ts';
import { ageLabel } from '../hub-client/sidebar.ts';
import styles from './Connectors.module.css';
import own from './Alerts.module.css';

const VIA: Record<'sdk' | 'panes', string> = { sdk: 'Kage runs Claude Code inside its hub.', panes: 'Kage runs Claude Code in terminal panes.' };

function since(at: number, now: number) {
  const age = ageLabel(at, now);
  return /^\d+[mh]$/.test(age) ? `${age} ago` : age === 'now' ? 'just now' : `on ${age}`;
}

function runnerLines(runner: Runner, now: number): { mark: MarkKind; state: string; lines: string[] } {
  switch (runner.state) {
    case 'unknown': return { mark: 'pause', state: 'Not known', lines: ['This Kage does not report runs yet. Update it with kage update.'] };
    case 'unchecked': return { mark: 'idle', state: 'Not checked yet', lines: [VIA[runner.via], 'Kage checks it on the first message it runs.'] };
    case 'ready': return { mark: 'done', state: 'Working', lines: [VIA[runner.via], `Last answered ${since(runner.at, now)}.`] };
    case 'failing': return { mark: 'failed', state: 'Not working', lines: [runner.fix, `Failing since ${since(runner.since, now)}.${runner.detail ? ` Cause: ${runner.detail}.` : ''}`] };
  }
}

export function Settings({ side, runner, checking, onCheck }: { side: SideParts; runner: Runner; checking: boolean; onCheck: () => void }) {
  const now = Date.now();
  const { mark, state, lines } = runnerLines(runner, now);
  return (
    <Shell side={side} title="Settings">
      <ul className={styles.list} aria-label="Settings">
        <li className={styles.row} data-state={runner.state === 'failing' ? 'trouble' : undefined}>
          <Mark kind={mark} />
          <div className={styles.lines}>
            <div className={styles.line}><span className={styles.title}>Runs with Claude Code</span><span className={styles.state}>{state}</span></div>
            {lines.map(line => <p key={line} className={styles.problem}>{line}</p>)}
            <div className={own.act}><Button size="small" busy={checking} onClick={onCheck}>Check again</Button></div>
          </div>
        </li>
      </ul>
    </Shell>
  );
}
