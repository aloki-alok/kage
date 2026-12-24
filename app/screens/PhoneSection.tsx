import { useState } from 'react';
import { Button } from '../design/Button.tsx';
import { Banner, Skeleton } from '../design/Feedback.tsx';
import { FormGroup } from '../design/Form.tsx';
import { copyText } from '../host/prefs.ts';
import { flowStep, justStarted, runAction, type Local, type Step } from '../hub-client/phone-flow.ts';
import type { ComputerAction, ComputerScreen } from '../hub-client/phone-setup.ts';
import { appWords } from '../hub-client/words.ts';
import { PhoneList } from './PhoneList.tsx';
import { PhoneSetup } from './PhoneSetup.tsx';
import { usePhoneView } from './usePhoneView.ts';
import styles from './PhoneSection.module.css';

const COPIED_MS = 2000;

type Phones = ReturnType<typeof usePhoneView>;

function Replace({ step, busy, change }: { step: Extract<Step, { kind: 'replace' }> } & Pick<Phones, 'busy' | 'change'>) {
  return (
    <FormGroup title="Phone">
      <div className={styles.replace}>
        <p role="alert">{appWords(step.sentence)}</p>
        <div className={styles.acts}>
          <Button tone="quiet" size="large" disabled={busy} onClick={() => void change('off')}>Cancel</Button>
          <Button tone="primary" size="large" busy={busy} onClick={() => void change('on', { replace: true, port: step.port })}>Replace it</Button>
        </div>
      </div>
    </FormGroup>
  );
}

function TurnOff({ busy, change }: Pick<Phones, 'busy' | 'change'>) {
  return <div className={styles.off}><Button tone="quiet" size="large" disabled={busy} onClick={() => void change('off')}>Turn off phones</Button></div>;
}

function useCopied() {
  const [copied, setCopied] = useState(false);
  const copy = (text: string) => void copyText(text).then(ok => {
    if (!ok) return;
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_MS);
  });
  const shown = (screen: ComputerScreen): ComputerScreen => (copied && screen.main.do === 'copy-address' ? { ...screen, main: { ...screen.main, label: 'Copied' } } : screen);
  return { copy, shown };
}

export function PhoneSection() {
  const { view, why, busy, change } = usePhoneView();
  const [local, setLocal] = useState<Local>(justStarted);
  const { copy, shown } = useCopied();
  if (!view) return why ? <Banner>{why}</Banner> : <Skeleton lines={[60, 80, 70]} />;
  const step = flowStep(view, local);
  const act = (action: ComputerAction, number?: string) => void runAction(action, { view, local, change, set: setLocal, copy, open: url => window.open(url, '_blank', 'noopener'), ...(number && { number }) });
  const later = () => { setLocal(justStarted); void change('close'); };
  return (
    <>
      {why && <Banner>{why}</Banner>}
      {step.kind === 'replace' && <Replace step={step} busy={busy} change={change} />}
      {step.kind === 'list' && <PhoneList view={view} problem={step.problem} busy={busy} change={change} onAdd={() => act('add-another')} />}
      {step.kind === 'setup' && (
        <div className={styles.setup}>
          {step.note && step.note !== why && <Banner>{appWords(step.note)}</Banner>}
          <PhoneSetup inDialog busy={busy} screen={shown(step.screen)} onAct={act} onLater={later} />
          {view.wanted && <TurnOff busy={busy} change={change} />}
        </div>
      )}
    </>
  );
}
