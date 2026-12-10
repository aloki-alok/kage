import { useState } from 'react';
import { GlyphTile, KageAvatar, LogoTile } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { Cast } from '../design/Cast.tsx';
import { Glyph } from '../design/Glyph.tsx';
import type { GlyphName } from '../design/glyphs.ts';
import { logoFor } from '../design/logos.ts';
import { Spinner } from '../design/Mark.tsx';
import { cleanName, cleanPhone, heroPieces, phoneProblem, shadowName } from '../design/firstrun.ts';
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
  return (
    <div className={styles.step}>
      <div className={styles.preview}><Cast text={shadowName(name)} size="name" /></div>
      <Head title="Name your shadow" lead="This is the name your team tags in Slack and GitHub." />
      <label className={styles.field}>
        <span>Name</span>
        <input autoFocus onFocus={event => event.target.select()} maxLength={20} autoComplete="off" spellCheck={false} value={name} onChange={event => onName(cleanName(event.target.value))} onKeyDown={event => { if (event.key === 'Enter') onNext(); }} />
      </label>
      <div className={styles.acts}><Next onClick={onNext} /></div>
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
  const next = () => { const why = phoneProblem(phone); setProblem(why); if (!why) onNext(); };
  const who = shadowName(name);
  return (
    <div className={styles.step}>
      <Head title={`Where should ${who} find you?`} lead="Questions and results go here first. You can change it later." />
      <div className={styles.choices} role="radiogroup" aria-label="Where it finds you">
        {CHOICES.map(c => (
          <button key={c.value} type="button" role="radio" aria-checked={home === c.value} className={styles.choice} onClick={() => onHome(c.value)}>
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

type NotifyProps = { name: string; home: Home; allowed: boolean; onAllow: () => void; onNext: () => void };

export function NotifyStep({ name, home, allowed, onAllow, onNext }: NotifyProps) {
  const who = shadowName(name);
  const app = home === 'app';
  return (
    <div className={styles.step}>
      <Head title={app ? 'Let it tap you on the shoulder' : 'Notifications stay off'} lead={app ? `When ${who} needs a yes, you can answer from the notification itself.` : `${who} will message you in your Slack DM. This app still shows every ask.`} />
      <div className={styles.demo}>
        <div className={styles.notice} data-on={allowed || undefined}>
          <KageAvatar size={38} />
          <div className={styles.noticeText}><b>{who} needs you<span>now</span></b><p>Merge the fix for workflow 1313?</p></div>
        </div>
      </div>
      <div className={styles.acts}>
        {app ? <><Button tone="primary" size="large" disabled={allowed} onClick={onAllow}>{allowed ? 'Allowed' : 'Allow notifications'}</Button><Button size="large" onClick={onNext}>Not now</Button></> : <Next onClick={onNext} />}
      </div>
    </div>
  );
}

type Account = { id: string; icon: 'slack' | 'github' | 'google' | 'chrome' | GlyphName; title: string; note: string; action: string };
const SIGN_IN: Account[] = [
  { id: 'slack', icon: 'slack', title: 'Slack', note: 'Answers where you or your team tag it.', action: 'Add to Slack' },
  { id: 'github', icon: 'github', title: 'GitHub', note: 'Reviews pull requests and answers tags.', action: 'Sign in' },
  { id: 'google', icon: 'google', title: 'Google', note: 'Gmail, Calendar and Meet in one sign-in.', action: 'Sign in' },
];
const ON_MAC: Account[] = [
  { id: 'chrome', icon: 'chrome', title: 'Chrome', note: 'Your default browser. Reads the pages you allow.', action: 'Add extension' },
  { id: 'screen', icon: 'mac', title: 'Screen', note: 'Records your screen when you ask.', action: 'Allow' },
];
const LATER: { id: string; icon: 'whatsapp' | GlyphName; title: string; note: string }[] = [
  { id: 'whatsapp', icon: 'whatsapp', title: 'WhatsApp', note: 'Link with a QR code' },
  { id: 'voice', icon: 'call', title: 'Voice calls', note: 'Answers the phone' },
  { id: 'siri', icon: 'siri', title: 'Siri', note: 'Ask from your iPhone' },
];

function AccountIcon({ icon }: { icon: Account['icon'] }) {
  const logo = logoFor(icon);
  return logo ? <LogoTile src={logo} size={34} /> : <GlyphTile name={icon as GlyphName} size={34} />;
}

type RowProps = { a: Account; state: ConnectState; onConnect: (id: string) => void };

function AccountRow({ a, state, onConnect }: RowProps) {
  return (
    <div className={styles.conn}>
      <AccountIcon icon={a.icon} />
      <span className={styles.connText}><b>{a.title}</b><span>{a.note}</span></span>
      <span className={styles.state}>
        {state === 'on' && <><Glyph name="done" />Done</>}
        {state === 'busy' && <><Spinner cell={3} />Waiting</>}
        {state === 'off' && <Button onClick={() => onConnect(a.id)}>{a.action}</Button>}
      </span>
    </div>
  );
}

type ConnectProps = { name: string; states: Record<string, ConnectState>; why?: string; onConnect: (id: string) => void; onNext: () => void };

export function ConnectStep({ name, states, why, onConnect, onNext }: ConnectProps) {
  const row = (a: Account) => <AccountRow key={a.id} a={a} state={states[a.id] ?? 'off'} onConnect={onConnect} />;
  return (
    <div className={styles.step}>
      <Head title={`What can ${shadowName(name)} reach?`} lead="Sign in once for each. Kagelets get their own, one tool at a time." />
      <div className={`${styles.later} ${styles.groupGap}`}><h3>Sign in</h3><div className={styles.conns}>{SIGN_IN.map(row)}</div></div>
      <div className={styles.later}><h3>On this Mac</h3><div className={styles.conns}>{ON_MAC.map(row)}</div></div>
      <div className={styles.later}>
        <h3>Later, in Setup</h3>
        <div className={styles.chips}>
          {LATER.map(l => (
            <span key={l.id} className={styles.chip} title={l.note}>
              <span className={styles.chipIcon}>{l.icon === 'whatsapp' ? <img src={logoFor('whatsapp')} alt="" /> : <Glyph name={l.icon} />}</span>{l.title}<small>{l.note}</small>
            </span>
          ))}
        </div>
      </div>
      {why && <p className={styles.problem} role="alert">{why}</p>}
      <div className={styles.acts}><Next onClick={onNext} /></div>
    </div>
  );
}

const TASKS = ['Tell me what changed in my repos this week', 'Summarize my unread mail from today', 'Watch my Stripe account for failed payments'];

type TaskProps = { name: string; task: string; onTask: (task: string) => void; finishing: boolean; why?: string; onFinish: () => void };

export function TaskStep({ name, task, onTask, finishing, why, onFinish }: TaskProps) {
  const who = shadowName(name);
  return (
    <div className={styles.step}>
      <Head title={`Give ${who} a first task`} lead="Pick one, or write your own." />
      <div className={styles.tasks}>
        {TASKS.map((t, i) => (
          <button key={t} type="button" className={styles.task} aria-pressed={task === t} onClick={() => onTask(t)}>
            <span>0{i + 1}</span>{t}<Glyph name="next" />
          </button>
        ))}
      </div>
      <label className={styles.field}>
        <span>Or your own</span>
        <input autoComplete="off" placeholder={`Ask ${who} to do something`} value={TASKS.includes(task) ? '' : task} onChange={event => onTask(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') onFinish(); }} />
      </label>
      {why && <p className={styles.problem} role="alert">{why}</p>}
      <div className={styles.acts}><Button tone="primary" size="large" busy={finishing} onClick={onFinish}>Start<Glyph name="next" /></Button></div>
    </div>
  );
}
