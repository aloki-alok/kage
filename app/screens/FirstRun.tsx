import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../design/Icon.tsx';
import { canStep, planSteps, stepFrom, STEPS, type StepName } from '../design/firstrun.ts';
import { firstRun, savedChanges, stillStarting, untilUp, type FirstRunProfile } from '../hub-client/first-run.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { NOT_RUNNING } from '../hub-client/words.ts';
import { fetchSettings } from '../hub-client/settings.ts';
import { useSlow } from './useSlow.ts';
import type { ActResult } from '../hub-client/chat.ts';
import { WhatsappLink } from './WhatsappLink.tsx';
import { ClaudeStep, ConnectStep, NameStep, NotifyStep, TaskStep } from './FirstRunSteps.tsx';
import { useClaude, type Claude } from './useClaude.ts';
import { useConnections } from './useConnections.ts';
import styles from './FirstRun.module.css';

const LEAVE_MS = 170;
const SIGNED_IN_MS = 900;
const SAYS_STARTING_MS = 3000;
const STARTING = 'Still starting. This saves by itself.';
const NEVER_STARTED = 'Kage did not start, so nothing was saved. Quit the Kage app and open it again.';
export const NAME_PREF = 'kage.setup.name';
export const SETUP_PREF = 'kage.setup';

const savedStep = (preview: boolean): StepName => STEPS.find(s => !preview && s === readPref(SETUP_PREF)) ?? 'name';

function useStepper(keep: boolean) {
  const [step, setStep] = useState(() => savedStep(!keep));
  const [leaving, setLeaving] = useState<StepName>();
  const [dir, setDir] = useState<1 | -1>(1);
  const at = useRef(performance.now());
  const here = useRef(step);
  useEffect(() => { if (keep) writePref(SETUP_PREF, step); }, [keep, step]);
  const go = useCallback((plan: readonly StepName[], by: 1 | -1, fromClick = true) => {
    if (!canStep(performance.now(), at.current, fromClick)) return;
    const next = stepFrom(plan, here.current, by);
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

function useLinkSheet(refresh: () => void) {
  const [linking, setLinking] = useState(false);
  const closeLink = useCallback(() => { setLinking(false); refresh(); }, [refresh]);
  return { linking, openLink: () => setLinking(true), closeLink };
}

function useLeft() {
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => { left.current = true; };
  }, []);
  return left;
}

function useSaving(preview: boolean) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string>();
  const lock = useRef(false);
  const left = useLeft();
  const [starting, setStarting] = useState(false);
  const slow = useSlow(busy, SAYS_STARTING_MS);
  async function run(patch: FirstRunProfile, task = ''): Promise<{ key?: string; held?: boolean } | undefined> {
    if (lock.current) return undefined;
    lock.current = true;
    setBusy(true);
    setWhy(undefined);
    const saved = await untilUp(() => firstRun.save(patch, preview), got => !left.current && stillStarting(got));
    if (saved.ok && task && !preview) await untilUp(fetchSettings, got => !left.current && !got);
    setStarting(Boolean(task));
    const result: ActResult = saved.ok && !left.current ? await firstRun.start(task, preview) : saved;
    setStarting(false);
    lock.current = false;
    setBusy(false);
    if (left.current) return undefined;
    if (result.ok) return result;
    setWhy(result.why === NOT_RUNNING ? NEVER_STARTED : result.why);
    return undefined;
  }
  return { busy, why, wait: slow && !starting ? STARTING : undefined, run };
}

function useName(initial: string | undefined, preview: boolean) {
  const [name, setName] = useState(() => (!preview && readPref(NAME_PREF)) || (initial ?? 'kage'));
  const typeName = (next: string) => { setName(next); if (!preview) writePref(NAME_PREF, next || undefined); };
  return [name, typeName] as const;
}

function useMovesOnOnceSignedIn(claude: Claude, onStep: boolean, next: () => void) {
  const before = useRef(claude.state);
  const [due, setDue] = useState(false);
  useEffect(() => {
    if (claude.state === 'in' && before.current !== 'in') setDue(true);
    before.current = claude.state;
  }, [claude.state]);
  useEffect(() => {
    if (!due || !onStep) return;
    const timer = setTimeout(() => { setDue(false); next(); }, SIGNED_IN_MS);
    return () => clearTimeout(timer);
  }, [due, onStep, next]);
}

type Initial = { kageName: string; homeUnset?: boolean; notifications: boolean };
type Props = { initial?: Initial | undefined; ownToken?: boolean; preview: boolean; review?: boolean; onDone: (key?: string, held?: boolean, later?: boolean) => void };

export function FirstRun({ initial, ownToken = false, preview, review, onDone }: Props) {
  const { step, leaving, dir, go } = useStepper(!preview && !review);
  const [name, setName] = useName(initial?.kageName, preview);
  const claude = useClaude({ preview, ownToken, on: !review });
  const links = useConnections(preview);
  const sheet = useLinkSheet(links.refresh);
  const saving = useSaving(preview);
  const [kept] = useState(() => savedChanges({ name: initial?.kageName, notifications: initial?.notifications }));
  const visitedClaude = useRef(false);
  visitedClaude.current ||= step === 'claude';
  const plan = planSteps({ claude: visitedClaude.current || claude.state !== 'in', connect: links.startable || step === 'connect', review: links.readable.length > 0 || step === 'task' });
  const planned = useRef(plan);
  planned.current = plan;
  const next = useCallback(() => go(planned.current, 1), [go]);
  const movesOn = useCallback(() => go(planned.current, 1, false), [go]);
  useMovesOnOnceSignedIn(claude, step === 'claude', movesOn);

  async function save(next: FirstRunProfile) {
    const patch = kept.patch(next);
    if (!await saving.run(patch)) return false;
    kept.saved(patch);
    return true;
  }
  async function saveName() {
    if (await save({ name, ...(initial?.homeUnset && { channel: 'app' as const }) })) movesOn();
  }
  async function saveNotify(notifications: boolean) {
    if (!await save({ notifications })) return;
    if (plan.at(-1) === 'notify') onDone();
    else movesOn();
  }
  async function startTask(task: string) {
    const started = await saving.run({}, task);
    if (started) onDone(started.key, started.held);
  }

  const last = <TaskStep name={name} connected={links.readable} finishing={saving.busy} why={saving.why} wait={saving.wait} onFinish={task => void startTask(task)} />;
  const view = (at: StepName) => {
    switch (at) {
      case 'name': return <NameStep name={name} busy={saving.busy} why={saving.why} wait={saving.wait} onName={setName} onNext={() => void saveName()} />;
      case 'claude': return <ClaudeStep name={name} state={claude.state} onSignIn={claude.signIn} onCheck={claude.check} onCancel={claude.cancel} onNext={next} />;
      case 'connect': return <ConnectStep name={name} rows={links.offered} states={links.conns} ends={links.ends} why={links.why} onConnect={id => void links.connect(id)} onLink={sheet.openLink} onNext={next} />;
      case 'notify': return <NotifyStep name={name} preview={preview} busy={saving.busy} why={saving.why} wait={saving.wait} onNext={allowed => void saveNotify(allowed)} />;
      default: return last;
    }
  };

  return (
    <FirstRunCard steps={plan} step={Math.max(0, plan.indexOf(step))} dir={dir} out={leaving && { at: leaving, view: view(leaving) }} review={review} preview={preview} finishing={saving.busy} stuck={Boolean(saving.wait)} onBack={() => go(plan, -1)} onSkip={() => onDone(undefined, undefined, true)} aside={sheet.linking && <WhatsappLink onClose={sheet.closeLink} onDone={sheet.closeLink} />}>
      {review ? last : view(step)}
    </FirstRunCard>
  );
}

type CardProps = { step: number; dir: 1 | -1; out?: { at: string; view: ReactNode } | undefined; review?: boolean | undefined; preview: boolean; finishing: boolean; stuck?: boolean; onBack: () => void; onSkip: () => void; aside?: ReactNode; children: ReactNode; steps?: readonly string[] | undefined };

export function FirstRunCard({ step, dir, out, review, preview, finishing, stuck = false, onBack, onSkip, aside, children, steps = STEPS }: CardProps) {
  return (
    <div className={styles.frame}>
      <div className={styles.card}>
        <header className={styles.bar} data-tauri-drag-region>
          {!review && step > 0 && <button disabled={finishing} type="button" className={styles.back} onClick={onBack}><Icon name="back" />Back</button>}
          <button type="button" className={styles.skip} disabled={finishing && !stuck} onClick={onSkip}>{preview ? 'Close preview' : review ? 'Close' : 'Finish later'}</button>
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
