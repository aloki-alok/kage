import { useState, type ReactNode } from 'react';
import { GlyphTile, KageAvatar } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { Cast } from '../design/Cast.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { Glyph } from '../design/Glyph.tsx';
import type { GlyphName } from '../design/glyphs.ts';
import { Spinner } from '../design/Mark.tsx';
import { cleanName, cleanPhone, phoneProblem, shadowName } from '../design/firstrun.ts';
import styles from './FirstRun.module.css';

export type Home = 'app' | 'slack';
export type ConnectState = 'off' | 'busy' | 'on';

type Heading = { title: string; lead: string };

function Head({ title, lead }: Heading) {
  return <><h1 className={styles.title}>{title}</h1><p className={styles.lead}>{lead}</p></>;
}

export function Hello({ onNext }: { onNext: () => void }) {
  return (
    <div className={styles.step}>
      <div className={styles.hero}><Cast text="kage" size="party" /></div>
      <Head title="Your very own shadow" lead="It works across Slack, GitHub, Google and the web, and keeps going while you are away." />
      <div className={styles.acts}><Button tone="primary" onClick={onNext}>Begin<Glyph name="next" /></Button></div>
    </div>
  );
}

export function NameStep({ name, onName, onNext }: { name: string; onName: (value: string) => void; onNext: () => void }) {
  return (
    <div className={styles.step}>
      <div className={styles.preview}><Cast text={shadowName(name)} size="glyph" /></div>
      <Head title="Name your shadow" lead="This is the name your team tags in Slack and GitHub." />
      <label className={styles.field}>
        <span>Name</span>
        <input autoFocus maxLength={20} autoComplete="off" spellCheck={false} value={name} placeholder="kage" onChange={event => onName(cleanName(event.target.value))} onKeyDown={event => { if (event.key === 'Enter') onNext(); }} />
      </label>
      <div className={styles.acts}><Button tone="primary" onClick={onNext}>Continue<Glyph name="next" /></Button></div>
    </div>
  );
}

type Choice = { value: Home; glyph: GlyphName; title: string; note: string; recommended?: true };
const CHOICES: Choice[] = [
  { value: 'app', glyph: 'mac', title: 'This app', note: 'Asks arrive as notifications. If the app is closed, they go to Slack.', recommended: true },
  { value: 'slack', glyph: 'channel', title: 'Slack DM', note: 'Asks arrive in your direct message with it, like today.' },
];

type HomeProps = { name: string; home: Home; onHome: (home: Home) => void; phone: string; onPhone: (phone: string) => void; onNext: () => void };

export function HomeStep({ name, home, onHome, phone, onPhone, onNext }: HomeProps) {
  const [problem, setProblem] = useState<string>();
  const next = () => { const why = phoneProblem(phone); setProblem(why); if (!why) onNext(); };
  return (
    <div className={styles.step}>
      <Head title={`Where should ${shadowName(name)} find you?`} lead="Questions and results go here first. You can change it later." />
      <div className={styles.choices} role="radiogroup" aria-label="Where it finds you">
        {CHOICES.map(c => (
          <button key={c.value} type="button" role="radio" aria-checked={home === c.value} className={styles.choice} onClick={() => onHome(c.value)}>
            <GlyphTile name={c.glyph} />
            <span className={styles.choiceText}><b>{c.title}{c.recommended && <i>recommended</i>}</b><span>{c.note}</span></span>
            <span className={styles.check}><Glyph name="done" /></span>
          </button>
        ))}
      </div>
      <label className={styles.phone}>
        <GlyphTile name="voice" />
        <span className={styles.choiceText}><b>Your phone, for a P0</b><span>Optional. {shadowName(name)} calls only when you are away.</span></span>
        <input type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 555 010 0000" aria-label="Your phone" aria-invalid={problem ? true : undefined} value={phone} onChange={event => { onPhone(cleanPhone(event.target.value)); setProblem(undefined); }} />
      </label>
      {problem && <p className={styles.problem} role="alert">{problem}</p>}
      <div className={styles.acts}><Button tone="primary" onClick={next}>Continue<Glyph name="next" /></Button></div>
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
      <div className={styles.notice}>
        <KageAvatar />
        <div><b>{who} needs you<span>now</span></b><p>Merge the fix for workflow 1313?</p></div>
      </div>
      <div className={styles.acts}>
        {app && !allowed && <><Button tone="primary" onClick={onAllow}>Allow notifications</Button><Button onClick={onNext}>Not now</Button></>}
        {app && allowed && <Button tone="primary" onClick={onNext}>Continue<Glyph name="next" /></Button>}
        {!app && <Button tone="primary" onClick={onNext}>Continue<Glyph name="next" /></Button>}
      </div>
    </div>
  );
}

type Account = { id: string; glyph: GlyphName; title: string; note: string; action: string };
const SIGN_IN: Account[] = [
  { id: 'slack', glyph: 'channel', title: 'Slack', note: 'Answers where you or your team tag it.', action: 'Add to Slack' },
  { id: 'github', glyph: 'code', title: 'GitHub', note: 'Reviews pull requests and answers tags.', action: 'Sign in' },
  { id: 'google', glyph: 'mail', title: 'Google', note: 'Gmail, Calendar and Meet in one sign-in.', action: 'Sign in' },
];
const ON_MAC: Account[] = [
  { id: 'chrome', glyph: 'open', title: 'Chrome', note: 'Your default browser. Reads the pages you allow.', action: 'Add extension' },
  { id: 'screen', glyph: 'mac', title: 'Screen', note: 'Records your screen when you ask.', action: 'Allow' },
];

function AccountRow({ a, state, onConnect }: { a: Account; state: ConnectState; onConnect: (id: string) => void }) {
  return (
    <FormRow lead={<GlyphTile name={a.glyph} />} label={a.title} description={a.note}>
      {state === 'on' && <span className={styles.state}><Glyph name="done" />Done</span>}
      {state === 'busy' && <span className={styles.state}><Spinner cell={2} />Waiting</span>}
      {state === 'off' && <Button size="small" onClick={() => onConnect(a.id)}>{a.action}</Button>}
    </FormRow>
  );
}

type ConnectProps = { name: string; states: Record<string, ConnectState>; why?: string; onConnect: (id: string) => void; onNext: () => void };

export function ConnectStep({ name, states, why, onConnect, onNext }: ConnectProps) {
  const row = (a: Account) => <AccountRow key={a.id} a={a} state={states[a.id] ?? 'off'} onConnect={onConnect} />;
  return (
    <div className={styles.step} data-wide>
      <Head title={`What can ${shadowName(name)} reach?`} lead="Sign in once for each. Kagelets get their own, one tool at a time." />
      <div className={styles.groups}>
        <FormGroup title="Sign in">{SIGN_IN.map(row)}</FormGroup>
        <FormGroup title="On this Mac">{ON_MAC.map(row)}</FormGroup>
        <p className={styles.later}>Later, in Setup: WhatsApp, voice calls and Siri.</p>
      </div>
      {why && <p className={styles.problem} role="alert">{why}</p>}
      <div className={styles.acts}><Button tone="primary" onClick={onNext}>Continue<Glyph name="next" /></Button></div>
    </div>
  );
}

const TASKS = ['Tell me what changed in my repos this week', 'Summarize my unread mail from today', 'Watch my Stripe account for failed payments'];

type TaskProps = { name: string; task: string; onTask: (task: string) => void; finishing: boolean; why?: string; onFinish: () => void };

export function TaskStep({ name, task, onTask, finishing, why, onFinish }: TaskProps): ReactNode {
  const who = shadowName(name);
  return (
    <div className={styles.step} data-wide>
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
      <div className={styles.acts}><Button tone="primary" busy={finishing} onClick={onFinish}>Start<Glyph name="next" /></Button></div>
    </div>
  );
}
