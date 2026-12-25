import { useEffect, useRef, useState } from 'react';
import { Button } from '../design/Button.tsx';
import { Banner, Skeleton } from '../design/Feedback.tsx';
import { FormGroup } from '../design/Form.tsx';
import { useName } from '../design/named.ts';
import { copyText, readPref, writePref } from '../host/prefs.ts';
import { bannerFor, flowStep, justStarted, readJoining, runAction, type Local, type Step } from '../hub-client/phone-flow.ts';
import type { ComputerAction, ComputerScreen, Leave } from '../hub-client/phone-setup.ts';
import { runKage } from '../hub-client/run.ts';
import { appWords } from '../hub-client/words.ts';
import { PhoneList } from './PhoneList.tsx';
import { PhoneSetup } from './PhoneSetup.tsx';
import { usePhoneView } from './usePhoneView.ts';
import styles from './PhoneSection.module.css';

const COPIED_MS = 2000;
const JOINING = 'kage.phoneJoining';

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

function useCopied() {
  const [copied, setCopied] = useState(false);
  const copy = (text: string) => void copyText(text).then(ok => {
    if (!ok) return;
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_MS);
  });
  const shown = (screen: ComputerScreen): ComputerScreen => (copied && screen.main?.do === 'copy-address' ? { ...screen, main: { ...screen.main, label: 'Copied' } } : screen);
  return { copy, shown };
}

function useLocal() {
  const [local, keep] = useState<Local>(() => ({ ...justStarted, joining: readJoining(readPref(JOINING), Date.now()) }));
  const set = (next: Local) => {
    writePref(JOINING, next.joining && JSON.stringify(next.joining));
    keep(next);
  };
  return [local, set] as const;
}

function useLanding(place: string) {
  const box = useRef<HTMLDivElement>(null), acted = useRef(false);
  useEffect(() => {
    const at = document.activeElement;
    if (!acted.current || (at && at !== document.body)) return;
    box.current?.querySelector<HTMLElement>('[data-first-focus]:not([inert] *), [data-landing]')?.focus({ preventScroll: true });
  }, [place]);
  const arm = () => { acted.current = true; };
  return { ref: box, onClickCapture: arm, onKeyDownCapture: arm };
}

const NOT_OPENED = 'Tailscale did not open. Open it on the computer Kage runs on. This moves on by itself.';

function useTailscale(at: string | undefined) {
  const [failedAt, setFailedAt] = useState<string>();
  const openTailscale = async () => { setFailedAt(undefined); if (!(await runKage('tailscale')).ok) setFailedAt(at); };
  return { openTailscale, notOpened: failedAt !== undefined && failedAt === at ? NOT_OPENED : undefined };
}

export function PhoneSection() {
  const { view, why, busy, change } = usePhoneView();
  const [local, setLocal] = useLocal();
  const name = useName();
  const { copy, shown } = useCopied();
  const step = view && flowStep(view, local, { name });
  const shownOnes = step?.kind === 'setup' ? `${step.screen.id} ${step.screen.number?.phones.length}` : view?.phones.length;
  const { openTailscale, notOpened } = useTailscale(step?.kind === 'setup' ? step.screen.id : undefined);
  const landing = useLanding(`${step?.kind} ${shownOnes}`);
  if (!view || !step) return why ? <Banner>{why}</Banner> : <Skeleton lines={[60, 80, 70]} />;
  const banner = notOpened ?? bannerFor(step, why);
  const act = (action: ComputerAction, value?: string) => void runAction(action, { view, local, value, busy, change, set: setLocal, copy, openTailscale, open: url => window.open(url, '_blank', 'noopener') });
  const leave = (how: Leave) => { setLocal(justStarted); void change(how === 'later' ? 'close' : 'off'); };
  return (
    <div className={styles.section} {...landing}>
      {banner && <Banner>{appWords(banner)}</Banner>}
      {step.kind === 'replace' && <Replace step={step} busy={busy} change={change} />}
      {step.kind === 'list' && <PhoneList view={view} busy={busy} change={change} onAdd={() => act('add-another')} />}
      {step.kind === 'setup' && (
        <div className={styles.setup}>
          <PhoneSetup inDialog busy={busy} screen={shown(step.screen)} onAct={act} onLeave={leave} />
        </div>
      )}
    </div>
  );
}
