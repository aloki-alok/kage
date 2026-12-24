import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../design/Icon.tsx';
import { canStep, stepFrom, STEPS } from '../design/firstrun.ts';
import { firstRun } from '../hub-client/first-run.ts';
import { accountEnds } from '../hub-client/accounts.ts';
import { fetchConnectors, type ConnectorView } from '../hub-client/connectors.ts';
import { WhatsappLink } from './WhatsappLink.tsx';
import { ConnectStep, Hello, HomeStep, NameStep, NotifyStep, TaskStep, type ConnectState, type Home } from './FirstRunSteps.tsx';
import styles from './FirstRun.module.css';

const LEAVE_MS = 170;
const CONNECT_PREVIEW_MS = 1200;

function useStepper() {
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState<number>();
  const [dir, setDir] = useState<1 | -1>(1);
  const at = useRef(performance.now());
  const here = useRef(0);
  const go = useCallback((by: 1 | -1) => {
    if (!canStep(performance.now(), at.current, true)) return;
    const next = stepFrom(here.current, by);
    if (next === here.current) return;
    setLeaving(here.current);
    setTimeout(() => setLeaving(undefined), LEAVE_MS);
    here.current = next;
    at.current = performance.now();
    setDir(by);
    setStep(next);
  }, []);
  return { step, leaving, dir, go };
}

const stub = (name: string, can: 'connect'): ConnectorView => ({ name, title: name, state: 'unset', failed: 0, can });
const PREVIEW = [stub('slack', 'connect'), stub('github', 'connect')];

function useLinkSheet(refresh: () => void) {
  const [linking, setLinking] = useState(false);
  const closeLink = useCallback(() => { setLinking(false); refresh(); }, [refresh]);
  return { linking, openLink: () => setLinking(true), closeLink };
}

function useConnections(preview: boolean) {
  const [conns, setConns] = useState<Record<string, ConnectState>>({});
  const [connectWhy, setConnectWhy] = useState<string>();
  const cancelled = useRef(new Set<string>());
  async function connect(id: string) {
    if (conns[id] === 'busy') {
      cancelled.current.add(id);
      setConns(c => ({ ...c, [id]: 'off' }));
      return;
    }
    if (conns[id] && conns[id] !== 'off') return;
    setConns(c => ({ ...c, [id]: 'busy' }));
    setConnectWhy(undefined);
    cancelled.current.delete(id);
    if (preview) {
      await new Promise(done => setTimeout(done, CONNECT_PREVIEW_MS));
      if (!cancelled.current.has(id)) setConns(c => ({ ...c, [id]: 'on' }));
      return;
    }
    const result = await firstRun.connect(id, preview);
    if (!result.ok) {
      setConns(c => ({ ...c, [id]: 'off' }));
      setConnectWhy(result.why);
      return;
    }
    for (let attempt = 0; attempt < 60; attempt++) {
      if (cancelled.current.has(id)) return;
      await new Promise(done => setTimeout(done, 2000));
      if (cancelled.current.has(id)) return;
      const got = await fetchConnectors();
      if (!got) continue;
      setList(got);
      if (got.some(c => c.name === id && (c.state === 'on' || c.state === 'waiting'))) {
        setConns(c => ({ ...c, [id]: 'on' }));
        return;
      }
    }
    setConns(c => ({ ...c, [id]: 'off' }));
    setConnectWhy('Still waiting for that sign-in. Finish it in the browser tab, then try again here.');
  }
  const [list, setList] = useState<ConnectorView[]>(preview ? PREVIEW : []);
  const refresh = useCallback(() => { if (!preview) void fetchConnectors().then(got => { if (got) setList(got); }); }, [preview]);
  useEffect(refresh, [refresh]);
  const connected = preview ? Object.keys(conns).filter(k => conns[k] === 'on') : list.filter(c => c.state === 'on').map(c => c.name);
  return { connected, conns, connectWhy, connect, ends: accountEnds(list), refresh };
}

type Props = { initial?: { kageName: string; channel: Home; phone: string; homeUnset?: boolean }; preview: boolean; review?: boolean; onDone: (key?: string, held?: boolean, later?: boolean) => void };

export function FirstRun({ initial, preview, review, onDone }: Props) {
  const { step, leaving, dir, go } = useStepper();
  const [name, setName] = useState(initial?.kageName ?? 'kage');
  const [home, setHome] = useState<Home>(initial?.homeUnset ? 'app' : initial?.channel ?? 'app');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [allowed, setAllowed] = useState(false);
  const { connected, conns, connectWhy, connect, ends, refresh } = useConnections(preview);
  const { linking, openLink, closeLink } = useLinkSheet(refresh);
  const [finishing, setFinishing] = useState(false);
  const [saveWhy, setSaveWhy] = useState<string>();
  const finishLock = useRef(false);

  async function finish(task: string) {
    if (finishLock.current) return;
    finishLock.current = true;
    setFinishing(true);
    setSaveWhy(undefined);
    const saved = review ? { ok: true as const } : await firstRun.save({ name: name || 'kage', channel: home, ...(phone !== (initial?.phone ?? '') && { phone: phone.trim() }), notifications: home === 'app' && allowed }, preview);
    const result = saved.ok ? await firstRun.start(task, preview) : saved;
    if (result.ok) { onDone(result.key, result.held); return; }
    setSaveWhy(result.why);
    finishLock.current = false;
    setFinishing(false);
  }

  const last = <TaskStep connected={connected} finishing={finishing} why={saveWhy} onFinish={task => void finish(task)} />;
  const next = () => go(1);
  const view = (n: number) => {
    switch (STEPS[n]) {
      case 'hello': return <Hello onNext={next} />;
      case 'name': return <NameStep name={name} onName={setName} onNext={next} />;
      case 'home': return <HomeStep name={name} home={home} onHome={setHome} phone={phone} onPhone={setPhone} onNext={next} />;
      case 'notify': return <NotifyStep name={name} home={home} preview={preview} onNext={value => { setAllowed(value); next(); }} />;
      case 'connect': return <ConnectStep name={name} states={conns} ends={ends} why={connectWhy} onConnect={id => void connect(id)} onLink={openLink} onNext={next} />;
      default: return last;
    }
  };

  return (
    <FirstRunCard step={step} dir={dir} out={leaving === undefined ? undefined : { at: leaving, view: view(leaving) }} review={review} preview={preview} finishing={finishing} onBack={() => go(-1)} onSkip={() => onDone(undefined, undefined, true)} aside={linking && <WhatsappLink onClose={closeLink} onDone={closeLink} />}>
      {review ? last : view(step)}
    </FirstRunCard>
  );
}

type CardProps = { step: number; dir: 1 | -1; out?: { at: number; view: ReactNode } | undefined; review?: boolean | undefined; preview: boolean; finishing: boolean; onBack: () => void; onSkip: () => void; aside?: ReactNode; children: ReactNode; steps?: readonly string[] | undefined };

export function FirstRunCard({ step, dir, out, review, preview, finishing, onBack, onSkip, aside, children, steps = STEPS }: CardProps) {
  return (
    <div className={styles.frame}>
      <div className={styles.card}>
        <header className={styles.bar} data-tauri-drag-region>
          {!review && step > 0 && <button disabled={finishing} type="button" className={styles.back} onClick={onBack}><Icon name="back" />Back</button>}
          <button type="button" className={styles.skip} disabled={finishing} onClick={onSkip}>{preview ? 'Close preview' : review ? 'Close' : 'Finish later'}</button>
          {!review && <div className={styles.progress} role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1} aria-label="First run progress">
            {steps.map((s, i) => <i key={s} data-done={i <= step || undefined} />)}
          </div>}
        </header>
        <div className={styles.host} data-dir={dir}>
          {out && <div key={`out-${out.at}`} className={styles.out} inert>{out.view}</div>}
          <div key={`in-${step}`} className={styles.in}>{children}</div>
        </div>
        {preview && <p className={styles.previewNote}>Preview. Nothing is saved.</p>}
      </div>
      {aside}
    </div>
  );
}
