import { useState } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Mark, type MarkKind } from '../design/Mark.tsx';
import { Button } from '../design/Button.tsx';
import { Banner } from '../design/Feedback.tsx';
import { FormGroup, FormPage, FormRow, InfoRow } from '../design/Form.tsx';
import { Segmented } from '../design/Segmented.tsx';
import { Select } from '../design/Select.tsx';
import { Stepper } from '../design/Stepper.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import { OwnerAvatar, GlyphTile, KageAvatar } from '../design/Avatar.tsx';
import { cleanName, cleanPhone, phoneProblem } from '../design/firstrun.ts';
import type { Runner } from '../hub-client/health.ts';
import { ageLabel } from '../hub-client/sidebar.ts';
import type { SettingsView } from '../hub-client/settings.ts';
import { usd, useSpend } from './Details.tsx';
import { useSettings } from './useSettings.ts';
import styles from './Settings.module.css';

const SWATCHES = ['#5b5349', '#2f5d50', '#3d4f7a', '#7a3d5c', '#8a5a14'] as const;
const MODELS = [{ value: 'default', label: 'Same as chats' }, { value: 'sonnet', label: 'Sonnet' }, { value: 'haiku', label: 'Haiku' }, { value: 'opus', label: 'Opus' }] as const;
const IDLE = [{ value: '15', label: '15 minutes' }, { value: '30', label: '30 minutes' }, { value: '60', label: '1 hour' }, { value: '240', label: '4 hours' }] as const;
const SANDBOX = [{ value: 'false', label: 'Off' }, { value: 'teammates', label: 'Teammates' }, { value: 'true', label: 'Everyone' }] as const;
const SANDBOX_SAYS: Record<string, string> = { false: 'No session runs in the sandbox. A hook still keeps your tokens closed.', teammates: 'Teammates and agents run in the sandbox. Your own sessions run free.', true: 'Every session runs in the sandbox, yours too.' };
const VIA: Record<'sdk' | 'panes', string> = { sdk: 'Agent SDK, with the kage plugin', panes: 'Terminal panes' };

function since(at: number, now: number) {
  const age = ageLabel(at, now);
  return /^\d+[mh]$/.test(age) ? `${age} ago` : age === 'now' ? 'just now' : `on ${age}`;
}

function runnerState(runner: Runner, now: number): { mark: MarkKind; state: string; line: string } {
  switch (runner.state) {
    case 'unknown': return { mark: 'pause', state: 'Not known', line: 'This kage does not report runs yet. Update it with kage update.' };
    case 'unchecked': return { mark: 'idle', state: 'Not checked yet', line: 'kage checks it on the first message it runs.' };
    case 'ready': return { mark: 'done', state: 'Working', line: `Last answered ${since(runner.at, now)}.` };
    case 'failing': return { mark: 'failed', state: 'Not working', line: `${runner.fix} Failing since ${since(runner.since, now)}.` };
  }
}

type Change = ReturnType<typeof useSettings>['change'];

function ProfileGroup({ view, change }: { view: SettingsView; change: Change }) {
  const [phone, setPhone] = useState(view.profile.phone);
  const [name, setName] = useState(view.profile.name);
  const bad = phoneProblem(phone);
  const from = view.profile.phoneFrom && view.profile.phone ? `From ${view.profile.phoneFrom}. ` : 'Optional. ';
  const swatch = (color: string) => (
    <button key={color} type="button" className={styles.swatch} style={{ background: color }} aria-label="Use this color" aria-pressed={(view.profile.color ?? SWATCHES[0]) === color} onClick={() => void change({ color }, v => ({ ...v, profile: { ...v.profile, color } }))} />
  );
  return (
    <FormGroup title="Profile">
      <FormRow lead={<OwnerAvatar name={view.profile.name || 'You'} size={44} {...(view.profile.color && { color: view.profile.color })} />} label={view.profile.name || 'You'} description={`Shown when ${view.shadowName} speaks for you`}>
        <span className={styles.swatches}>{SWATCHES.map(swatch)}</span>
      </FormRow>
      <FormRow label="Your name">
        <TextField label="Your name" value={name} onChange={e => setName(e.target.value)} onBlur={() => name !== view.profile.name && void change({ name }, v => ({ ...v, profile: { ...v.profile, name } }))} />
      </FormRow>
      <FormRow lead={<GlyphTile name="call" />} label="Your phone, for a P0" description={`${from}Called only when something is down and you are away.`} below={bad && <p className={styles.bad} role="alert">{bad}</p>}>
        <TextField label="Your phone number" type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 555 010 0000" bad={Boolean(bad)} value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} onBlur={() => !bad && phone !== view.profile.phone && void change({ phone }, v => ({ ...v, profile: { ...v.profile, phone } }))} />
      </FormRow>
    </FormGroup>
  );
}

function FactsGroup({ view, forget }: { view: SettingsView; forget: (id: string) => Promise<void> }) {
  const who = view.shadowName;
  return (
    <FormGroup title={`What ${who} knows about you`} note={`${who} adds to this as it learns, and uses it in every chat. Your phone and name live here too, so nothing is asked twice.`}>
      {view.facts.length === 0 && <FormRow label={`Nothing yet. ${who} adds what it learns here.`} />}
      {view.facts.map(f => (
        <FormRow key={f.id} label={f.label} description={f.source}>
          <span className={styles.fact}>{f.value}</span>
          <Button onClick={() => void forget(f.id)}>Forget</Button>
        </FormRow>
      ))}
    </FormGroup>
  );
}

function ShadowGroup({ view, change }: { view: SettingsView; change: Change }) {
  const [name, setName] = useState(view.shadowName);
  return (
    <FormGroup title="Your shadow">
      <FormRow lead={<KageAvatar size={44} />} label={view.shadowName} description="Its icon shows on every reply" />
      <FormRow label="Name" description="The name your team tags in Slack and GitHub.">
        <TextField label="Your shadow's name" value={name} maxLength={20} onChange={e => setName(cleanName(e.target.value))} onBlur={() => name && name !== view.shadowName && void change({ shadowName: name }, v => ({ ...v, shadowName: name }))} />
      </FormRow>
    </FormGroup>
  );
}

type CodeProps = { view: SettingsView; change: Change; runner: Runner; checking: boolean; onCheck: () => void };

function ClaudeGroup({ view, change, runner, checking, onCheck }: CodeProps) {
  const spend = useSpend();
  const { mark, state, line } = runnerState(runner, Date.now());
  const info = (
    <>
      <InfoRow label="Status" value={state} />
      {runner.state !== 'unknown' && runner.state !== 'failing' && <InfoRow label="Runs through" value={VIA[runner.via]} />}
      {spend && <InfoRow label="Spent today" value={`${usd(spend.today)}, ${spend.turns} turns`} />}
      {spend?.average !== undefined && <InfoRow label="7-day average" value={`${usd(spend.average)} a day`} />}
    </>
  );
  return (
    <FormGroup title="Claude Code" more={
      <>
        <FormRow lead={<Mark kind={mark} />} label="Claude login" description={`${line} kage uses its own seat, not yours.`} tone={runner.state === 'failing' ? 'trouble' : undefined}>
          <Button busy={checking} onClick={onCheck}>Check again</Button>
        </FormRow>
        <FormRow label="Model for scheduled jobs" description="Chats use the model set in Claude Code.">
          <Select label="Model for scheduled jobs" value={view.model as 'default'} options={MODELS} onChange={model => void change({ model }, v => ({ ...v, model }))} />
        </FormRow>
        <FormRow label="Sessions at once" description="Tasks over the limit wait their turn.">
          <Stepper label="Sessions at once" min={1} max={12} value={view.sessions} onChange={sessions => void change({ sessions }, v => ({ ...v, sessions }))} />
        </FormRow>
        <FormRow label="Close a quiet session after" description="It reopens with its history.">
          <Select label="Close a quiet session after" value={String(view.idleMinutes) as '30'} options={IDLE} onChange={m => void change({ idleMinutes: Number(m) }, v => ({ ...v, idleMinutes: Number(m) }))} />
        </FormRow>
        <FormRow label="Sandbox" description={SANDBOX_SAYS[view.sandbox]}>
          <Segmented label="Sandbox" options={SANDBOX} value={view.sandbox} onChange={sandbox => void change({ sandbox }, v => ({ ...v, sandbox }))} />
        </FormRow>
      </>
    }>{info}</FormGroup>
  );
}

type SettingsProps = { side: SideParts; runner: Runner; checking: boolean; onCheck: () => void; onWelcome: () => void };

export function Settings({ side, runner, checking, onCheck, onWelcome }: SettingsProps) {
  const { view, why, change, forget } = useSettings();
  return (
    <Shell side={side} title="Settings" sub={`${view.shadowName} on this Mac`}>
      <FormPage>
        {why && <Banner>{why}</Banner>}
        <ProfileGroup key={`p:${view.profile.name}:${view.profile.phone}`} view={view} change={change} />
        <FactsGroup view={view} forget={forget} />
        <ShadowGroup key={`s:${view.shadowName}`} view={view} change={change} />
        <ClaudeGroup view={view} change={change} runner={runner} checking={checking} onCheck={onCheck} />
        <FormGroup title="Telemetry">
          <FormRow label="Send usage counts" description={view.telemetry ? 'Counts and failure codes only. Never message text, prompts, replies or tool input.' : 'Off. Nothing leaves this Mac.'}>
            <Switch label="Send usage counts" checked={view.telemetry} onChange={telemetry => void change({ telemetry }, v => ({ ...v, telemetry }))} />
          </FormRow>
        </FormGroup>
        <FormGroup title="Welcome">
          <FormRow label="Show the welcome again" description="Go through the first-run steps again. Nothing is saved.">
            <Button onClick={onWelcome}>Show</Button>
          </FormRow>
        </FormGroup>
      </FormPage>
    </Shell>
  );
}
