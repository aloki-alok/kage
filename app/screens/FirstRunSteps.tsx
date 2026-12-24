import { validName } from '../../src/core/app-contract.ts';
import type { ClaudeState } from '../hub-client/claude.ts';
import { logoName, shownName } from '../hub-client/kage-name.ts';
import { reviewRequest, sources } from '../hub-client/first-run.ts';
import { Switch } from '../design/Switch.tsx';
import { useNotificationSetup } from './useNotificationSetup.ts';
import { useState } from 'react';
import { KageAvatar, LogoTile, IconTile } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { Cast } from '../design/Cast.tsx';
import { Icon } from '../design/Icon.tsx';
import type { IconName } from '../design/icons.ts';
import { logoFor } from '../design/logos.ts';
import type { Account } from '../hub-client/accounts.ts';
import type { RowEnd } from '../hub-client/connectors.ts';
import { Spinner } from '../design/Mark.tsx';
import { NAME_MAX, cleanName, heroPieces } from '../design/firstrun.ts';
import styles from './FirstRun.module.css';

export type ConnectState = 'off' | 'busy' | 'on';

function Head({ title, lead }: { title: string; lead: string }) {
  return <><h1 className={styles.title}>{title}</h1><p className={styles.lead}>{lead}</p></>;
}

function Next({ label = 'Continue', onClick }: { label?: string; onClick: () => void }) {
  return <Button tone="primary" size="large" onClick={onClick}>{label}<Icon name="next" /></Button>;
}

const PIECES = heroPieces();
const sizeFor = (name: string) => (name.length > 14 ? 'word' : name.length > 8 ? 'name' : 'hero');

function Hero({ name }: { name: string }) {
  return (
    <div className={styles.hero} aria-hidden="true">
      {PIECES.map((p, i) => (
        <span key={i} className={p.mark ? `${styles.piece} ${styles.mark}` : styles.piece} style={{ left: p.x, top: p.y, opacity: p.opacity, animationDelay: `${p.delay}ms`, ['--dx' as string]: `${p.dx}px`, ['--dy' as string]: `${p.dy}px`, ...(p.mark ? {} : { width: p.size, height: p.size }) }}>{p.mark}</span>
      ))}
      <span className={styles.word}><Cast text={name} size={sizeFor(name)} /></span>
    </div>
  );
}

function Said({ why, wait }: { why?: string | undefined; wait?: string | undefined }) {
  if (why) return <p className={styles.problem} role="alert">{why}</p>;
  return wait ? <p className={styles.note} role="status">{wait}</p> : null;
}

type NameProps = { name: string; busy?: boolean; wait?: string | undefined; why?: string | undefined; onName: (value: string) => void; onNext: () => void };

export function NameStep({ name, busy, wait, why, onName, onNext }: NameProps) {
  const [typed, setTyped] = useState(false);
  const valid = !name || validName(name);
  const next = () => { if (valid && !busy) onNext(); };
  return (
    <div className={styles.step}>
      <Hero name={logoName(name)} />
      <Head title="Name your shadow" lead="It does your work on your computer. Keep this name, or type your own." />
      <label className={styles.field}>
        <span>Name</span>
        <input autoFocus onFocus={event => event.target.select()} maxLength={NAME_MAX} autoComplete="off" spellCheck={false} readOnly={busy} value={typed ? name : shownName(name)} onChange={event => { setTyped(true); onName(cleanName(event.target.value)); }} onKeyDown={event => { if (event.key === 'Enter') next(); }} />
      </label>
      {!valid && <p className={styles.problem} role="alert">Start with a letter and use at least two characters.</p>}
      <Said why={why} wait={wait} />
      <div className={styles.acts}><Button tone="primary" size="large" busy={busy} onClick={next}>Continue<Icon name="next" /></Button></div>
    </div>
  );
}

type ClaudeWords = { title: string; lead: (who: string) => string; action?: string; waiting?: string };
const WHY = (who: string) => `${who} thinks with your Claude account. You sign in with Anthropic, in your browser.`;
const CLAUDE: Record<ClaudeState, ClaudeWords> = {
  checking: { title: 'Sign in to Claude', lead: WHY, waiting: 'Checking your sign-in' },
  out: { title: 'Sign in to Claude', lead: WHY, action: 'Sign in to Claude' },
  waiting: { title: 'Finish in your browser', lead: () => 'Sign in on the page that opened. This screen moves on by itself.', waiting: 'Waiting for you to sign in' },
  failed: { title: 'The sign-in did not finish', lead: () => 'Try again, and finish on the page that opens in your browser.', action: 'Try again' },
  offline: { title: 'You are offline', lead: () => 'Connect to the internet, then sign in to Claude.', action: 'Try again' },
  unknown: { title: 'Kage could not check your sign-in', lead: () => 'Claude did not answer. Try again in a moment.', action: 'Try again' },
  in: { title: 'Signed in to Claude', lead: who => `${who} works with your Claude account.`, action: 'Continue' },
};

type ClaudeProps = { name: string; state: ClaudeState; onSignIn: () => void; onCheck: () => void; onCancel: () => void; onNext: () => void };

export function ClaudeStep({ name, state, onSignIn, onCheck, onCancel, onNext }: ClaudeProps) {
  const who = shownName(name), words = CLAUDE[state];
  const act = state === 'in' ? onNext : state === 'unknown' ? onCheck : onSignIn;
  return (
    <div className={styles.step}>
      <KageAvatar size={60} />
      <div className={styles.alertHead} aria-live="polite"><Head title={words.title.replace('Kage', who)} lead={words.lead(who)} /></div>
      {words.waiting && <p className={styles.waiting} role="status"><Spinner cell={3} />{words.waiting}</p>}
      <div className={styles.acts}>
        {words.action && <Button tone="primary" size="large" onClick={act}>{words.action}</Button>}
        {state === 'waiting' && <><Button size="large" onClick={onSignIn}>Open the page again</Button><Button tone="quiet" size="large" onClick={onCancel}>Cancel</Button></>}
      </div>
    </div>
  );
}

type NotifyProps = { name: string; preview: boolean; busy?: boolean; wait?: string | undefined; why?: string | undefined; onNext: (allowed: boolean) => void };

export function NotifyStep({ name, preview, busy, wait, why, onNext }: NotifyProps) {
  const check = useNotificationSetup(preview, shownName(name));
  const sent = check.test === 'sent';
  return (
    <div className={styles.step}>
      <KageAvatar size={60} />
      <div className={styles.alertHead} aria-live="polite">
        <Head title={sent ? 'Did you see the banner?' : `Hear from ${shownName(name)} when it needs you`} lead={check.hint} />
      </div>
      <Said why={why} wait={wait} />
      <div className={styles.acts}>
        {sent && <Button tone="primary" size="large" busy={busy} onClick={() => onNext(true)}>I saw it</Button>}
        {check.showSettings && <Button tone={check.blocked ? 'primary' : 'plain'} size="large" onClick={check.settings}>Open Settings</Button>}
        {!check.blocked && <Button tone={sent ? 'plain' : 'primary'} size="large" busy={check.test === 'busy'} onClick={check.send}>{check.label}</Button>}
      </div>
      <Button tone="quiet" disabled={busy || check.test === 'busy'} onClick={() => onNext(false)}>Continue without notifications</Button>
    </div>
  );
}

function AccountIcon({ icon }: { icon: string }) {
  const logo = logoFor(icon);
  return logo ? <LogoTile src={logo} size={34} /> : <IconTile name={icon as IconName} size={34} />;
}

type RowProps = { a: Account; state: ConnectState; end?: RowEnd; onConnect: (id: string) => void; onLink: () => void };

function AccountRow({ a, state, end, onConnect, onLink }: RowProps) {
  return (
    <div className={styles.conn}>
      <AccountIcon icon={a.icon} />
      <span className={styles.connText}><b>{a.title}</b><span>{a.note}</span></span>
      <span className={styles.state}>
        {state === 'on' && <><Icon name="done" />Done</>}
        {state === 'busy' && <><Spinner cell={3} />Waiting <Button tone="quiet" size="small" onClick={() => onConnect(a.id)}>Cancel</Button></>}
        {state === 'off' && end && 'button' in end && end.button.action === 'disconnect' && <span>Connected</span>}
        {state === 'off' && end && 'button' in end && end.button.action !== 'disconnect' && <Button onClick={() => (end.button.action === 'link' ? onLink() : onConnect(a.id))}>{end.button.label}</Button>}
        {state === 'off' && end && 'word' in end && <span className={styles.soon}>{end.word}</span>}
      </span>
    </div>
  );
}

type ConnectProps = { name: string; rows: Account[]; states: Record<string, ConnectState>; ends: Record<string, RowEnd>; why?: string | undefined; onConnect: (id: string) => void; onLink: () => void; onNext: () => void };

export function ConnectStep({ name, rows, states, ends, why, onConnect, onLink, onNext }: ConnectProps) {
  return (
    <div className={styles.step}>
      <Head title={`Where else can people reach ${shownName(name)}?`} lead="Optional. You can add these later in Settings." />
      <div className={`${styles.later} ${styles.groupGap}`}><div className={styles.conns}>{rows.map(a => <AccountRow key={a.id} a={a} state={states[a.id] ?? 'off'} end={ends[a.id]} onConnect={onConnect} onLink={onLink} />)}</div></div>
      {why && <p className={styles.problem} role="alert">{why}</p>}
      <div className={styles.acts}><Next onClick={onNext} /></div>
    </div>
  );
}

type TaskProps = { name?: string; connected: string[]; finishing: boolean; wait?: string | undefined; why?: string | undefined; onFinish: (task: string) => void };

export function TaskStep({ name = '', connected, finishing, wait, why, onFinish }: TaskProps) {
  const who = shownName(name);
  const [selected, setSelected] = useState<string[]>([]);
  const [drafts, setDrafts] = useState(false);
  const [custom, setCustom] = useState(false);
  const [task, setTask] = useState('');
  const options = sources.filter(s => connected.includes(s.id));
  const start = () => onFinish(custom ? task : reviewRequest(connected, selected, drafts));
  return (
    <div className={styles.step}>
      <Head title={custom ? 'Start a private chat' : 'What’s still open?'} lead={custom ? `Give ${who} a task in the app.` : `${who} will check the past week and bring up to five items to a private chat. You decide what to keep, change or skip.`} />
      {custom ? <label className={styles.field}>
        <span>Your task</span>
        <input autoFocus autoComplete="off" value={task} onChange={event => setTask(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && task.trim() && !event.nativeEvent.isComposing) start(); }} />
      </label> : <div className={styles.review}>
        <div className={styles.source}>
          <KageAvatar size={34} />
          <div><b>{who}</b><p>Memory and pending work</p></div>
          <Icon name="done" />
        </div>
        {options.map(s => <div key={s.id} className={styles.source}>
          <AccountIcon icon={s.id} />
          <div><b>{s.title}</b><p>{s.scope}</p></div>
          <Switch label={s.title} checked={selected.includes(s.id)} onChange={on => setSelected(old => on ? [...old, s.id] : old.filter(id => id !== s.id))} />
        </div>)}
        <div className={styles.source}>
          <div><b>Prepare drafts after I choose</b><p>{drafts ? 'Drafts stay in this chat. Nothing gets sent.' : `${who} will ask before drafting anything.`}</p></div>
          <Switch label="Prepare drafts" checked={drafts} onChange={setDrafts} />
        </div>
      </div>}
      <Said why={why} wait={wait} />
      <div className={styles.acts}>
        <Button tone="primary" size="large" busy={finishing} disabled={custom && !task.trim()} onClick={start}>{custom ? 'Start chat' : 'Review my work'}</Button>
        <Button size="large" disabled={finishing} onClick={() => setCustom(!custom)}>{custom ? 'Review open work' : 'Write a task'}</Button>
        <Button tone="quiet" size="large" disabled={finishing} onClick={() => onFinish('')}>Skip</Button>
      </div>
    </div>
  );
}
