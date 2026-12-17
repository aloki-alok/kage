import { validName } from '../../src/core/app-contract.ts';
import { reviewRequest, sources } from '../hub-client/first-run.ts';
import { Switch } from '../design/Switch.tsx';
import { notifyPermission, requestTest } from '../host/alerts.ts';
import { useState, type KeyboardEvent } from 'react';
import { GlyphTile, KageAvatar, LogoTile } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { Cast } from '../design/Cast.tsx';
import { Glyph } from '../design/Glyph.tsx';
import type { GlyphName } from '../design/glyphs.ts';
import { logoFor } from '../design/logos.ts';
import { REACH, USE, type Account } from '../hub-client/accounts.ts';
import type { RowEnd } from '../hub-client/connectors.ts';
import { Spinner } from '../design/Mark.tsx';
import { NAME_MAX, cleanName, cleanPhone, heroPieces, phoneProblem, shadowName } from '../design/firstrun.ts';
import { nextTab } from '../design/tabs-math.ts';
import styles from './FirstRun.module.css';

export type Home = 'app' | 'slack';
export type ConnectState = 'off' | 'busy' | 'on';

function Head({ title, lead }: { title: string; lead: string }) {
  return <><h1 className={styles.title}>{title}</h1><p className={styles.lead}>{lead}</p></>;
}

function Next({ label = 'Continue', onClick }: { label?: string; onClick: () => void }) {
  return <Button tone="primary" size="large" onClick={onClick}>{label}<Glyph name="next" /></Button>;
}

const PIECES = heroPieces();

export function Hello({ onNext }: { onNext: () => void }) {
  return (
    <div className={styles.step}>
      <div className={styles.hero} aria-hidden="true">
        {PIECES.map((p, i) => (
          <span key={i} className={p.mark ? `${styles.piece} ${styles.mark}` : styles.piece} style={{ left: p.x, top: p.y, opacity: p.opacity, animationDelay: `${p.delay}ms`, ['--dx' as string]: `${p.dx}px`, ['--dy' as string]: `${p.dy}px`, ...(p.mark ? {} : { width: p.size, height: p.size }) }}>{p.mark}</span>
        ))}
        <span className={styles.word}><Cast text="kage" size="hero" /></span>
      </div>
      <Head title="Your very own shadow" lead="It works across Slack, GitHub, Google and the web, and keeps going while you are away." />
      <div className={styles.acts}><Next label="Begin" onClick={onNext} /></div>
    </div>
  );
}

export function NameStep({ name, onName, onNext }: { name: string; onName: (value: string) => void; onNext: () => void }) {
  const valid = !name || validName(name);
  return (
    <div className={styles.step}>
      <div className={styles.preview}><Cast text={shadowName(name)} size="name" /></div>
      <Head title="Name your shadow" lead="This is the name your team tags in Slack and GitHub." />
      <label className={styles.field}>
        <span>Name</span>
        <input autoFocus onFocus={event => event.target.select()} maxLength={NAME_MAX} autoComplete="off" spellCheck={false} value={name} onChange={event => onName(cleanName(event.target.value))} onKeyDown={event => { if (valid && event.key === 'Enter') onNext(); }} />
      </label>
      {!valid && <p className={styles.problem} role="alert">Start with a letter and use at least two characters.</p>}
      <div className={styles.acts}><Next onClick={() => { if (valid) onNext(); }} /></div>
    </div>
  );
}

type Choice = { value: Home; tile: 'mac' | 'slack'; title: string; note: string; recommended?: true };
const CHOICES: Choice[] = [
  { value: 'app', tile: 'mac', title: 'This app', note: 'Asks arrive as notifications. If the app is closed, they go to Slack.', recommended: true },
  { value: 'slack', tile: 'slack', title: 'Slack DM', note: 'Asks arrive in your direct message with it, like today.' },
];

type HomeProps = { name: string; home: Home; onHome: (home: Home) => void; phone: string; fromWhere?: string; onPhone: (phone: string) => void; onNext: () => void };

export function HomeStep({ name, home, onHome, phone, fromWhere, onPhone, onNext }: HomeProps) {
  const [problem, setProblem] = useState<string>();
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = nextTab(CHOICES.length, CHOICES.findIndex(c => c.value === home), event.key === 'ArrowDown' ? 'ArrowRight' : event.key === 'ArrowUp' ? 'ArrowLeft' : event.key);
    const choice = CHOICES[at];
    if (!choice || choice.value === home) return;
    event.preventDefault();
    onHome(choice.value);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-choice="${choice.value}"]`)?.focus());
  };
  const next = () => { const why = phoneProblem(phone); setProblem(why); if (!why) onNext(); };
  const who = shadowName(name);
  return (
    <div className={styles.step}>
      <Head title={`Where should ${who} find you?`} lead="Questions and results go here first. You can change it later." />
      <div className={styles.choices} role="radiogroup" aria-label="Where it finds you" onKeyDown={move}>
        {CHOICES.map(c => (
          <button key={c.value} type="button" role="radio" data-choice={c.value} aria-checked={home === c.value} tabIndex={home === c.value ? 0 : -1} className={styles.choice} onClick={() => onHome(c.value)}>
            {c.tile === 'slack' ? <LogoTile src={logoFor('slack') ?? ''} size={36} /> : <GlyphTile name="mac" size={36} />}
            <span className={styles.choiceText}><b>{c.title}{c.recommended && <i>recommended</i>}</b><span>{c.note}</span></span>
            <span className={styles.check}><Glyph name="done" /></span>
          </button>
        ))}
      </div>
      <label className={styles.phone}>
        <GlyphTile name="call" size={36} />
        <span className={styles.phoneText}><b>Your phone, for a P0</b><span>{fromWhere && phone ? `From ${fromWhere}. Called only when you are away.` : `Optional. ${who} calls only when you are away.`}</span></span>
        <input className={styles.tin} type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 555 010 0000" aria-label="Your phone" aria-invalid={problem ? true : undefined} value={phone} onChange={event => { onPhone(cleanPhone(event.target.value)); setProblem(undefined); }} />
      </label>
      {problem && <p className={styles.problem} role="alert">{problem}</p>}
      <div className={styles.acts}><Next onClick={next} /></div>
    </div>
  );
}

type NotifyProps = { name: string; home: Home; preview: boolean; onNext: (allowed: boolean) => void };

export function NotifyStep({ name, home, preview, onNext }: NotifyProps) {
  const [test, setTest] = useState<'idle' | 'busy' | 'sent' | 'failed'>('idle');
  const app = home === 'app';
  async function send() {
    setTest('busy');
    const sent = preview || await requestTest();
    setTest(sent ? 'sent' : 'failed');
  }
  const hint = notifyPermission() === 'native' ? 'Check System Settings → Notifications → Kage.' : 'Check notification permissions for this site.';
  return (
    <div className={styles.step}>
      <KageAvatar size={54} />
      <Head title={app ? 'Check your notifications' : 'Notifications stay off'} lead={app ? 'Look for a Kage test banner outside this window. Only confirm if you see it.' : `${shadowName(name)} will message you in your Slack DM. This app still shows every ask.`} />
      {app && test === 'failed' && <p role="alert" className={styles.problem}>Could not send the test. {hint}</p>}
      {app && test === 'sent' && <p role="status" className={styles.lead}>{preview ? 'Preview only. No banner was sent.' : hint}</p>}
      <div className={styles.acts}>
        {app ? <>
          {test === 'sent' && <Button tone="primary" size="large" onClick={() => onNext(true)}>I saw it</Button>}
          <Button tone={test === 'sent' ? 'plain' : 'primary'} size="large" busy={test === 'busy'} onClick={() => void send()}>{test === 'idle' ? 'Send a test' : 'Try again'}</Button>
          <Button size="large" disabled={test === 'busy'} onClick={() => onNext(false)}>Turn off notifications</Button>
        </> : <Next onClick={() => onNext(false)} />}
      </div>
    </div>
  );
}

function AccountIcon({ icon }: { icon: string }) {
  const logo = logoFor(icon);
  return logo ? <LogoTile src={logo} size={34} /> : <GlyphTile name={icon as GlyphName} size={34} />;
}

type RowProps = { a: Account; state: ConnectState; end?: RowEnd; onConnect: (id: string) => void; onLink: () => void };

function AccountRow({ a, state, end, onConnect, onLink }: RowProps) {
  return (
    <div className={styles.conn}>
      <AccountIcon icon={a.icon} />
      <span className={styles.connText}><b>{a.title}</b><span>{a.note}</span></span>
      <span className={styles.state}>
        {state === 'on' && <><Glyph name="done" />Done</>}
        {state === 'busy' && <><Spinner cell={3} />Waiting <Button tone="quiet" size="small" onClick={() => onConnect(a.id)}>Cancel</Button></>}
        {state === 'off' && end && 'button' in end && end.button.action === 'disconnect' && <span>Connected</span>}
        {state === 'off' && end && 'button' in end && end.button.action !== 'disconnect' && <Button onClick={() => (end.button.action === 'link' ? onLink() : onConnect(a.id))}>{end.button.label}</Button>}
        {state === 'off' && end && 'word' in end && <span className={styles.soon}>{end.word}</span>}
      </span>
    </div>
  );
}

type ConnectProps = { name: string; states: Record<string, ConnectState>; ends: Record<string, RowEnd>; why?: string; onConnect: (id: string) => void; onLink: () => void; onNext: () => void };

export function ConnectStep({ name, states, ends, why, onConnect, onLink, onNext }: ConnectProps) {
  const row = (a: Account) => <AccountRow key={a.id} a={a} state={states[a.id] ?? 'off'} end={ends[a.id]} onConnect={onConnect} onLink={onLink} />;
  return (
    <div className={styles.step}>
      <Head title={`What can ${shadowName(name)} reach?`} lead="Sign in once for each. Kagelets get their own, one tool at a time." />
      <div className={`${styles.later} ${styles.groupGap}`}><h3>Where people reach {shadowName(name)}</h3><div className={styles.conns}>{REACH.map(row)}</div></div>
      <div className={styles.later}><h3>What {shadowName(name)} can use</h3><div className={styles.conns}>{USE.map(row)}</div></div>
      {why && <p className={styles.problem} role="alert">{why}</p>}
      <div className={styles.acts}><Next onClick={onNext} /></div>
    </div>
  );
}

type TaskProps = { connected: string[]; finishing: boolean; why?: string; onFinish: (task: string) => void };

export function TaskStep({ connected, finishing, why, onFinish }: TaskProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [drafts, setDrafts] = useState(false);
  const [custom, setCustom] = useState(false);
  const [task, setTask] = useState('');
  const options = sources.filter(s => connected.includes(s.id));
  const start = () => onFinish(custom ? task : reviewRequest(connected, selected, drafts));
  return (
    <div className={styles.step}>
      <Head title={custom ? 'Start a private chat' : 'What’s still open?'} lead={custom ? 'Give Kage a task in the app.' : 'Kage will check the past week and bring up to five items to a private chat. You decide what to keep, change or skip.'} />
      {custom ? <label className={styles.field}>
        <span>Your task</span>
        <input autoFocus autoComplete="off" value={task} onChange={event => setTask(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && task.trim() && !event.nativeEvent.isComposing) start(); }} />
      </label> : <div className={styles.review}>
        <div className={styles.source}>
          <KageAvatar size={34} />
          <div><b>Kage</b><p>Memory and pending work</p></div>
          <Glyph name="done" />
        </div>
        {options.map(s => <div key={s.id} className={styles.source}>
          <AccountIcon icon={s.id} />
          <div><b>{s.title}</b><p>{s.scope}</p></div>
          <Switch label={s.title} checked={selected.includes(s.id)} onChange={on => setSelected(old => on ? [...old, s.id] : old.filter(id => id !== s.id))} />
        </div>)}
        <div className={styles.source}>
          <div><b>Prepare drafts after I choose</b><p>{drafts ? 'Drafts stay in this chat. Nothing gets sent.' : 'Kage will ask before drafting anything.'}</p></div>
          <Switch label="Prepare drafts" checked={drafts} onChange={setDrafts} />
        </div>
      </div>}
      {why && <p className={styles.problem} role="alert">{why}</p>}
      <div className={styles.acts}>
        <Button tone="primary" size="large" busy={finishing} disabled={custom && !task.trim()} onClick={start}>{custom ? 'Start chat' : 'Review my work'}</Button>
        <Button size="large" disabled={finishing} onClick={() => setCustom(!custom)}>{custom ? 'Review open work' : 'Write a task'}</Button>
        <Button tone="quiet" size="large" disabled={finishing} onClick={() => onFinish('')}>Skip</Button>
      </div>
    </div>
  );
}
