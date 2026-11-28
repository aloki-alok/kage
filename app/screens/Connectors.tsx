import { useEffect, useState, type ReactNode } from 'react';
import { Shell } from '../design/Shell.tsx';
import { Mark } from '../design/Mark.tsx';
import { Button } from '../design/Button.tsx';
import { Skeleton, Banner } from '../design/Feedback.tsx';
import { fetchConnectors, type ConnectorState, type ConnectorView } from '../hub-client/connectors.ts';
import { ageLabel } from '../hub-client/sidebar.ts';
import { copyText } from '../host/prefs.ts';
import styles from './Connectors.module.css';

const EVERY_MS = 10_000;
const MARK: Record<ConnectorState, 'failed' | 'pause' | 'plug'> = { trouble: 'failed', off: 'pause', unset: 'pause', on: 'plug' };
const HINT: Partial<Record<ConnectorState, string>> = { off: 'Run this in a terminal to turn it back on.', unset: 'Run this in a terminal. Kage asks for what it needs.' };
const SAID: Record<ConnectorState, string> = { trouble: 'Having trouble', off: 'Off', unset: 'Not set up', on: 'On' };

function useConnectors() {
  const [list, setList] = useState<ConnectorView[] | 'failed'>();
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pull = () => void fetchConnectors().then(got => { if (!stopped) setList(got ?? 'failed'); }).finally(() => {
      if (!stopped) timer = setTimeout(pull, EVERY_MS);
    });
    pull();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  return list;
}

function Command({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.command}>
      <code>{command}</code>
      <Button size="small" tone="quiet" onClick={() => void copyText(command).then(setCopied)}>{copied ? 'Copied' : 'Copy'}</Button>
    </div>
  );
}

function Row({ c, now }: { c: ConnectorView; now: number }) {
  const heard = c.heard ? `heard ${ageLabel(c.heard, now)}${/^\d+[mh]$/.test(ageLabel(c.heard, now)) ? ' ago' : ''}` : undefined;
  return (
    <li className={styles.row} data-state={c.state}>
      <Mark kind={MARK[c.state]} />
      <div className={styles.lines}>
        <div className={styles.line}><span className={styles.title}>{c.title}</span><span className={styles.state}>{SAID[c.state]}</span>{heard && <span className={styles.meta}>{heard}</span>}</div>
        {c.problem && <p className={styles.problem}>{c.problem}{c.failed > 0 ? ` (${c.failed} failed in the last hour)` : ''}</p>}
        {c.command && <><p className={styles.hint}>{HINT[c.state]}</p><Command command={c.command} /></>}
      </div>
    </li>
  );
}

export function Connectors({ nav, navFoot, tools }: { nav: ReactNode; navFoot: ReactNode; tools: ReactNode }) {
  const list = useConnectors(), now = Date.now();
  const look = Array.isArray(list) ? list.filter(c => c.state === 'trouble').length : 0;
  const sub = !Array.isArray(list) ? undefined : look ? `${look} need${look === 1 ? 's' : ''} a look` : `${list.filter(c => c.state === 'on').length} of ${list.length} on`;
  return (
    <Shell nav={nav} navFoot={navFoot} title="Connectors" sub={sub} tools={tools}>
      {list === undefined && <Skeleton lines={[70, 60, 75, 55]} />}
      {list === 'failed' && <div className={styles.banner}><Banner>Could not load connectors. Kage tries again in a few seconds.</Banner></div>}
      {Array.isArray(list) && <ul className={styles.list}>{list.map(c => <Row key={c.name} c={c} now={now} />)}</ul>}
    </Shell>
  );
}
