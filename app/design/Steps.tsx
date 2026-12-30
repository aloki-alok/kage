import { useState } from 'react';
import { Icon } from './Icon.tsx';
import { visibleSteps } from './steps-view.ts';
import styles from './Steps.module.css';

export type StepItem = { id: string; title: string; output?: string; failed?: boolean };

type StepsProps = { summary: string; took?: string; state?: 'done' | 'live' | 'failed'; steps: readonly StepItem[]; open?: boolean; onToggle?: (open: boolean) => void };

function StepRows({ steps }: { steps: readonly StepItem[] }) {
  const [all, setAll] = useState(false);
  const { shown, hidden } = visibleSteps(steps, all);
  return (
    <ol className={styles.list}>
      {hidden > 0 && <li><button type="button" className={styles.more} onClick={() => setAll(true)}>Show all {steps.length} steps</button></li>}
      {shown.map(step => (
        <li key={step.id} className={styles.step} data-failed={step.failed || undefined}>
          <span className={styles.stepTitle}>{step.title}</span>
          {step.output && <pre className={styles.output}>{step.output}</pre>}
        </li>
      ))}
    </ol>
  );
}

export function StepsLine({ summary, took, state = 'done', steps, open: controlled, onToggle }: StepsProps) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const toggle = () => { setOwn(!open); onToggle?.(!open); };
  const line = state === 'live' ? `${summary}…` : took ? `${summary}, ${took}` : summary;
  return (
    <div className={styles.steps} data-state={state}>
      <button type="button" className={styles.line} aria-expanded={open} onClick={toggle} disabled={!steps.length}>
        <span className={styles.ripple} aria-hidden />
        <span>{state === 'failed' && 'Failed: '}{line}</span>
        {steps.length > 0 && <span className={styles.caret} data-open={open || undefined}><Icon name="next" size={12} /></span>}
      </button>
      {open && <StepRows steps={steps} />}
    </div>
  );
}
