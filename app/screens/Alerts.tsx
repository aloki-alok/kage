import type { ReactNode } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Mark, type MarkKind } from '../design/Mark.tsx';
import { Button } from '../design/Button.tsx';
import { EmptyState } from '../design/Feedback.tsx';
import { Markdown } from '../design/Chat.tsx';
import type { OwnerAlert } from '../hub-client/alerts.ts';
import { ageLabel } from '../hub-client/sidebar.ts';
import styles from './Connectors.module.css';
import own from './Alerts.module.css';

const MARK: Record<OwnerAlert['kind'], MarkKind> = { decision: 'needs', question: 'needs', runner: 'failed', incident: 'failed', setup: 'plug', update: 'done', result: 'done' };
const SAID: Record<OwnerAlert['kind'], string> = { decision: 'Approve a step', question: 'Kage asked you', runner: 'Claude Code is not running', incident: 'Something failed', setup: 'Setup', update: 'Update', result: 'Done' };

export type AlertActions = { placeOf: (key: string) => string | undefined; onDecide: (id: string) => void; onSettings: () => void };

function Body({ alert, placeOf }: { alert: OwnerAlert; placeOf: AlertActions['placeOf'] }) {
  switch (alert.kind) {
    case 'decision': return <p className={styles.problem}><code>{alert.tool}</code> {alert.preview}{placeOf(alert.key) ? ` · ${placeOf(alert.key)}` : ''}</p>;
    case 'question': return <p className={styles.problem}>{alert.row.title}{alert.row.sub ? ` · ${alert.row.sub}` : ''}</p>;
    case 'runner': return <><p className={styles.problem}>{alert.fix}</p>{alert.detail && <p className={styles.hint}>{alert.detail}</p>}</>;
    default: return <div className={own.note}><Markdown text={alert.text} /></div>;
  }
}

function action(alert: OwnerAlert, o: AlertActions): ReactNode {
  if (alert.kind === 'decision' || alert.kind === 'question') return <div className={own.act}><Button size="small" onClick={() => o.onDecide(alert.id)}>Decide</Button></div>;
  if (alert.kind === 'runner') return <div className={own.act}><Button size="small" onClick={o.onSettings}>Open settings</Button></div>;
  return null;
}

function Row({ alert, now, ...o }: { alert: OwnerAlert; now: number } & AlertActions) {
  const at = 'at' in alert ? alert.at : undefined;
  return (
    <li className={styles.row} data-state={alert.kind === 'runner' || alert.kind === 'incident' ? 'trouble' : undefined}>
      <Mark kind={MARK[alert.kind]} />
      <div className={styles.lines}>
        <div className={styles.line}><span className={styles.title}>{SAID[alert.kind]}</span>{at !== undefined && <span className={styles.meta}>{ageLabel(at, now)}</span>}</div>
        <Body alert={alert} placeOf={o.placeOf} />
        {action(alert, o)}
      </div>
    </li>
  );
}

export function Alerts({ side, tabs, alerts, ...o }: { side: SideParts; tabs: ReactNode; alerts: OwnerAlert[] } & AlertActions) {
  const now = Date.now();
  const waiting = alerts.filter(a => a.kind === 'decision' || a.kind === 'question' || a.kind === 'runner').length;
  return (
    <Shell side={side} title="Kage" sub={waiting ? `${waiting} need${waiting === 1 ? 's' : ''} you` : undefined} tools={tabs}>
      {alerts.length
        ? <ul className={styles.list} aria-label="Alerts">{alerts.map(a => <Row key={a.id} alert={a} now={now} {...o} />)}</ul>
        : <EmptyState glyph="ok" lead="Nothing needs you">Approvals, questions, failures, setup problems and updates show here.</EmptyState>}
    </Shell>
  );
}
