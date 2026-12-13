import { useCallback, useEffect, useRef, useState } from 'react';
import { Glyph } from '../design/Glyph.tsx';
import { canStep, shadowName, stepFrom, STEPS } from '../design/firstrun.ts';
import { firstRun } from '../hub-client/first-run.ts';
import { accountEnds } from '../hub-client/accounts.ts';
import { fetchConnectors, type ConnectorView } from '../hub-client/connectors.ts';
import { WhatsappLink } from './WhatsappLink.tsx';
import { askToNotify } from '../host/alerts.ts';
import { ConnectStep, Hello, HomeStep, NameStep, NotifyStep, TaskStep, type ConnectState, type Home } from './FirstRunSteps.tsx';
import styles from './FirstRun.module.css';

const LEAVE_MS = 170;
const CONNECT_PREVIEW_MS = 1200;
const ALLOW_ADVANCE_MS = 1500;

function useStepper() {
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState<number>();
  const [dir, setDir] = useState<1 | -1>(1);
  const at = useRef(performance.now());
  const here = useRef(0);
  const go = useCallback((by: 1 | -1, fromClick = true) => {
    if (!canStep(performance.now(), at.current, fromClick)) return;
    const next = stepFrom(here.current, by);
    if (next === here.current) return;
    setLeaving(here.current);
    setTimeout(() => setLeaving(undefined), LEAVE_MS);
    here.current = next;
    at.current = performance.now();
    setDir(by);
    setStep(next);
  }, []);
  return { step, leaving, dir, go, here };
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
      const end = accountEnds(got)[id];
      const word = end && 'word' in end ? end.word : undefined;
      if (word && ['On', 'Signed in', 'Allowed'].includes(word)) {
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
  return { conns, connectWhy, connect, ends: accountEnds(list), refresh };
}

type Props = { preview: boolean; onDone: (task?: string) => void };

export function FirstRun({ preview, onDone }: Props) {
  const { step, leaving, dir, go, here } = useStepper();
  const [name, setName] = useState('kage');
  const [home, setHome] = useState<Home>('app');
  const [phone, setPhone] = useState('');
  const [allowed, setAllowed] = useState(false);
  const { conns, connectWhy, connect, ends, refresh } = useConnections(preview);
  const { linking, openLink, closeLink } = useLinkSheet(refresh);
  const [task, setTask] = useState('');
  const [finishing, setFinishing] = useState(false);
  const [saveWhy, setSaveWhy] = useState<string>();
  const finishLock = useRef(false);

  async function allow() {
    if (!preview) await askToNotify();
    setAllowed(true);
    const at = here.current;
    setTimeout(() => { if (here.current === at) go(1, false); }, ALLOW_ADVANCE_MS);
  }

  async function finish(skip = false) {
    if (finishLock.current) return;
    finishLock.current = true;
    setFinishing(true);
    setSaveWhy(undefined);
    const result = skip ? { ok: true as const } : await firstRun.save({ name: shadowName(name), channel: home, ...(phone.trim() && { phone: phone.trim() }), notifications: allowed }, preview);
    if (!result.ok) { setSaveWhy(result.why); finishLock.current = false; setFinishing(false); return; }
    onDone(!skip && !preview && task.trim() ? task.trim() : undefined);
  }

  const next = () => go(1);
  const view = (n: number) => {
    switch (STEPS[n]) {
      case 'hello': return <Hello onNext={next} />;
      case 'name': return <NameStep name={name} onName={setName} onNext={next} />;
      case 'home': return <HomeStep name={name} home={home} onHome={setHome} phone={phone} onPhone={setPhone} onNext={next} />;
      case 'notify': return <NotifyStep name={name} home={home} allowed={allowed} onAllow={() => void allow()} onNext={next} />;
      case 'connect': return <ConnectStep name={name} states={conns} ends={ends} why={connectWhy} onConnect={id => void connect(id)} onLink={openLink} onNext={next} />;
      default: return <TaskStep name={name} task={task} onTask={setTask} finishing={finishing} why={saveWhy} onFinish={() => void finish()} />;
    }
  };

  return (
    <div className={styles.frame}>
      <div className={styles.card}>
        {step > 0 && <button type="button" className={styles.back} onClick={() => go(-1)}><Glyph name="back" />Back</button>}
        <button type="button" className={styles.skip} onClick={() => void finish(true)}>{preview ? 'Close preview' : 'Finish later'}</button>
        <div className={styles.progress} role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-label="First run progress">
          {STEPS.map((s, i) => <i key={s} data-done={i <= step || undefined} />)}
        </div>
        <div className={styles.host} data-dir={dir}>
          {leaving !== undefined && <div key={`out-${leaving}`} className={styles.out} inert>{view(leaving)}</div>}
          <div key={`in-${step}`} className={styles.in}>{view(step)}</div>
        </div>
        {preview && <p className={styles.previewNote}>Preview. Nothing is saved.</p>}
      </div>
      {linking && <WhatsappLink onClose={closeLink} onDone={closeLink} />}
    </div>
  );
}
