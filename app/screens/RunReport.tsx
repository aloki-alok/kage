import { useState } from 'react';
import { copyText } from '../host/prefs.ts';
import { Button } from '../design/Button.tsx';
import { titleOf } from '../hub-client/connectors.ts';
import { CopyText } from './CopyText.tsx';
import type { AppFix, AppProblem, AppReport, AppRun } from '../hub-client/run.ts';
import styles from './Options.module.css';

const RUN_WORDS: Record<AppRun, string> = { start: 'Start Kage', stop: 'Stop', restart: 'Restart', update: 'Update', check: 'Check again', tunnel: 'Try again', 'pair-chrome': 'Pair Chrome', tailscale: 'Sign in to Tailscale', 'claude-status': 'Check again', 'claude-sign-in': 'Sign in to Claude', 'claude-sign-in-cancel': 'Cancel' };

function Fix({ fix, onRun }: { fix: AppFix; onRun: (run: AppRun) => void }) {
  if ('url' in fix) return <a className={styles.link} href={fix.url} target="_blank" rel="noopener">{fix.label}</a>;
  return <Button size="small" onClick={() => onRun(fix.run)}>{RUN_WORDS[fix.run]}</Button>;
}

function Problem({ problem, onRun }: { problem: AppProblem; onRun: (run: AppRun) => void }) {
  const [copied, setCopied] = useState(false);
  const details = problem.details;
  return (
    <li className={styles.problem} role={problem.tone === 'bad' ? 'alert' : undefined}>
      <span className={problem.tone === 'bad' ? styles.bad : styles.said}>{problem.say}</span>
      {(problem.fix || details) && <span className={styles.fixes}>
        {problem.fix && <Fix fix={problem.fix} onRun={onRun} />}
        {details && <Button tone="quiet" size="small" onClick={() => void copyText(details).then(setCopied)}>{copied ? 'Copied' : 'Copy details'}</Button>}
      </span>}
    </li>
  );
}

const ADDRESS = /^(\S+) is .* at (https?:\/\/\S+)$/;

function addressesIn(fine: string[]) {
  return fine.flatMap(line => { const [, name, url] = ADDRESS.exec(line) ?? []; return name && url ? [{ name, url }] : []; });
}

export function RunReport({ report, onRun }: { report: AppReport; onRun: (run: AppRun) => void }) {
  const { ok, summary, problems } = report;
  const addresses = addressesIn(report.fine), fine = report.fine.filter(line => !ADDRESS.test(line));
  return (
    <div className={styles.report}>
      {(ok || problems.length !== 1) && <span className={ok ? styles.said : styles.bad} role={ok ? 'status' : 'alert'}>{summary}</span>}
      {problems.length > 0 && <ul className={styles.problems}>{problems.map((p, i) => <Problem key={`${i}:${p.say}`} problem={p} onRun={onRun} />)}</ul>}
      {addresses.map(({ name, url }) => <div key={url} className={styles.said}>Address for {titleOf(name)}<CopyText text={url} /></div>)}
      {fine.length > 0 && <details className={styles.fine}>
        <summary>{fine.length === 1 ? '1 part is fine' : `${fine.length} parts are fine`}</summary>
        <ul>{fine.map((line, i) => <li key={`${i}:${line}`}>{line}</li>)}</ul>
      </details>}
    </div>
  );
}
