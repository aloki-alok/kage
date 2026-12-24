import { ComputerOnly } from './ComputerOnly.tsx';
import { there } from '../hub-client/computer.ts';
import { SECTIONS, type Section } from './settings-sections.ts';
import { throughDoor } from '../hub-client/door.ts';
import { ALERT_PREVIEWS, writePref } from '../host/prefs.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { usePref, useTheme } from '../host/use-prefs.ts';
import { usePhone } from '../design/phone.ts';
import { useRef, useState, type ReactNode } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Mark, type MarkKind } from '../design/Mark.tsx';
import { Button } from '../design/Button.tsx';
import { Banner, Skeleton } from '../design/Feedback.tsx';
import { FormGroup, FormPage, FormRow, InfoRow } from '../design/Form.tsx';
import { Segmented } from '../design/Segmented.tsx';
import { Tabs } from '../design/Tabs.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import { OwnerAvatar, IconTile, KageAvatar } from '../design/Avatar.tsx';
import { NAME_MAX, cleanName, cleanPhone, phoneProblem } from '../design/firstrun.ts';
import { e164, type Channel, type SettingsView } from '../hub-client/settings.ts';
import type { Runner } from '../hub-client/health.ts';
import { ageLabel } from '../hub-client/age-label.ts';
import { usd, useSpend } from './Details.tsx';
import type { SettingsState } from './useSettings.ts';
import { chooseTheme } from '../host/theme.ts';
import { useNotificationSetup } from './useNotificationSetup.ts';
import { MailWatch } from './MailWatch.tsx';
import { RunRow } from './Options.tsx';
import { AwayGroup, ClaudeToken, PrivacyGroup, RunningGroup, WorkGroups } from './WorkSettings.tsx';
import { VoiceGroup } from './VoiceSettings.tsx';
import styles from './Settings.module.css';

const VIA: Record<'sdk' | 'panes', string> = { sdk: 'Agent SDK, with the Kage plugin', panes: 'Terminal panes' };

function since(at: number, now: number) {
  const age = ageLabel(at, now);
  return /^\d+[mh]$/.test(age) ? `${age} ago` : age === 'now' ? 'just now' : `on ${age}`;
}

export function runnerState(runner: Runner, now: number): { mark: MarkKind; state: string; line: string } {
  switch (runner.state) {
    case 'unknown': return { mark: 'pause', state: 'Not known', line: 'This Kage does not report runs yet. Press Update below.' };
    case 'unchecked': return { mark: 'idle', state: 'Not checked yet', line: 'Kage checks it on the first message it runs.' };
    case 'ready': return { mark: 'done', state: 'Working', line: `Last answered ${since(runner.at, now)}.` };
    case 'failing': return { mark: 'failed', state: 'Not working', line: `${runner.fix} Failing since ${since(runner.since, now)}.` };
  }
}

type Change = SettingsState['change'];

const CHANNELS = [{ value: 'app', label: 'This app' }, { value: 'slack', label: 'Slack DM' }] as const;

function ProfileGroup({ view, change, saving }: { view: SettingsView; change: Change; saving?: boolean }) {
  const [phone, setPhone] = useState(view.phone);
  const [name, setName] = useState(view.ownerName ?? '');
  const bad = phoneProblem(phone);
  const saveName = () => { const next = name.trim(); if (next && next !== view.ownerName) void change({ name: next }, v => ({ ...v, ownerName: next })); };
  const savePhone = () => { if (!bad && phone !== view.phone) void change({ phone: e164(phone) }, v => ({ ...v, phone })); };
  return (
    <FormGroup title="Profile">
      <FormRow lead={<OwnerAvatar name={view.ownerName ?? 'You'} size={44} />} label={view.ownerName ?? 'You'} description={`Shown when ${shownName(view.kageName)} speaks for you`} />
      <FormRow label="Your name">
        <TextField disabled={saving} label="Your name" value={name} maxLength={80} onChange={e => setName(e.target.value)} onBlur={saveName} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
      <FormRow lead={<IconTile name="call" />} label="Your phone, for a P0" description="Called only when something is down and you are away." below={bad && <p className={styles.bad} role="alert">{bad}</p>}>
        <TextField disabled={saving} label="Your phone number" type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 555 010 0000" bad={Boolean(bad)} value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} onBlur={savePhone} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
    </FormGroup>
  );
}

function NotifyPermissionRow({ who, phone = false }: { who: string; phone?: boolean }) {
  const check = useNotificationSetup(false, who, phone);
  return (
    <FormRow label={phone ? 'Notifications' : check.native ? 'Mac notifications' : 'Browser notifications'} description={check.hint}>
      {check.showSettings && <Button size="small" onClick={check.settings}>Open Settings</Button>}
      {!check.blocked && <Button size="small" busy={check.test === 'busy'} onClick={check.send}>{check.label}</Button>}
    </FormRow>
  );
}

const WAITING_LABELS: Record<string, string> = { channel: 'Questions channel', notifications: 'Notifications', gmailWatch: 'Mail watch', name: 'Your name', phone: 'Phone', kageName: 'Kage name' };

function PreviewsRow() {
  const previews = usePref(ALERT_PREVIEWS) === 'on';
  return (
    <FormRow label="Message previews" description="Show reply text and thread titles in notifications on this device. These may appear on the lock screen.">
      <Switch label="Message previews" checked={previews} onChange={on => writePref(ALERT_PREVIEWS, on ? 'on' : undefined)} />
    </FormRow>
  );
}

function DeviceAlerts({ on, who }: { on: boolean; who: string }) {
  const phone = usePhone();
  return (
    <FormGroup title="This device" note={on ? undefined : `Notifications are off on ${there('this computer')}.`}>
      <PreviewsRow />
      <NotifyPermissionRow who={who} phone={phone} />
    </FormGroup>
  );
}

function ChannelGroup({ view, change, saving }: { view: SettingsView; change: Change; saving?: boolean }) {
  const waiting = view.waiting.length ? ` Waiting to apply: ${view.waiting.map(f => WAITING_LABELS[f] ?? f).join(', ')}.` : '';
  const note = (view.channel === 'app' ? 'Asks arrive as notifications. If the app is closed, they go to Slack.' : `Asks arrive in your direct message with ${shownName(view.kageName)}. This app still shows every ask.`) + waiting;
  const awayUntil = view.away.until ? new Date(view.away.until).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <FormGroup title={`Where ${shownName(view.kageName)} finds you`}>
      <FormRow label="Questions and results go to" description={note}>
        <Segmented label={`Where ${shownName(view.kageName)} finds you`} options={CHANNELS} value={view.channel} disabled={saving} onChange={(channel: Channel) => void change({ channel }, v => ({ ...v, channel }))} />
      </FormRow>
      <FormRow label="Notifications" description="Get alerts for private replies, questions, approvals and problems.">
        <Switch label="Notifications" checked={view.notifications} disabled={saving} onChange={notifications => void change({ notifications }, v => ({ ...v, notifications }))} />
      </FormRow>
      {!throughDoor && view.notifications && <PreviewsRow />}
      {!throughDoor && <NotifyPermissionRow who={shownName(view.kageName)} />}
      <MailWatch settings={{ view, change, saving: Boolean(saving) }} />
      {view.away.on && <FormRow label="Away" description={`${shownName(view.kageName)} is away${awayUntil ? ` until ${awayUntil}` : ''}. The stand-in answers simple things; everything else waits for you.`} />}
    </FormGroup>
  );
}

function FactsGroup({ view, forget }: { view: SettingsView; forget: (key: string) => Promise<void> }) {
  const who = shownName(view.kageName);
  return (
    <FormGroup title={`What ${who} knows about you`} note={`${who} adds to this as it learns, and uses it in every chat. Your phone and name live in Profile, so nothing is asked twice.`}>
      {view.facts.length === 0 && <FormRow label={`Nothing yet. ${who} adds what it learns here.`} />}
      {view.facts.map(f => (
        <FormRow key={f.key} label={f.label} description={f.source}>
          <span className={styles.fact}>{f.value}</span>
          <Button onClick={() => void forget(f.key)}>Forget</Button>
        </FormRow>
      ))}
    </FormGroup>
  );
}

function ShadowGroup({ view, change, saving }: { view: SettingsView; change: Change; saving?: boolean }) {
  const [name, setName] = useState(view.kageName);
  const save = () => { if (name && name !== view.kageName) void change({ kageName: name }, v => ({ ...v, kageName: name })); };
  return (
    <FormGroup title="Your shadow">
      <FormRow lead={<KageAvatar size={44} />} label={shownName(view.kageName)} description="Its icon shows on every reply" />
      <FormRow label="Name" description="What you call it. Applies when it is quiet.">
        <TextField disabled={saving} label="Your shadow's name" value={name} maxLength={NAME_MAX} onChange={e => setName(cleanName(e.target.value))} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
    </FormGroup>
  );
}

type CodeProps = { view: SettingsView; runner: Runner; checking: boolean; onCheck: () => void; onSaved: () => void };

function ClaudeGroup({ view, runner, checking, onCheck, onSaved }: CodeProps) {
  const spend = useSpend(), signedOut = view.signedIn === false, now = runnerState(runner, Date.now());
  const ownToken = view.options.some(o => o.key === 'claudeToken' && o.saved);
  const loggedOut = signedOut || (runner.state === 'failing' && runner.cause === 'signed-out');
  const said = ownToken ? 'Kage uses its own Claude login, and it stopped working. Replace its token below.' : 'Press Sign in to Claude, then send your message again.';
  const { mark, state, line } = loggedOut ? { mark: 'failed' as const, state: 'Signed out', line: said } : now;
  const canSignIn = !ownToken && loggedOut;
  const trouble = signedOut || runner.state === 'failing';
  return (
    <FormGroup title="Claude Code" note={trouble ? undefined : 'Kage uses its own Claude seat, not yours.'}>
      <FormRow lead={mark === 'idle' ? undefined : <Mark kind={mark} />} label={state} description={line} tone={trouble ? 'trouble' : undefined}>
        <Button busy={checking} onClick={onCheck}>Check again</Button>
      </FormRow>
      {canSignIn && <RunRow run="claude-sign-in" label="Claude sign-in" description="Opens your browser. Finish there, then come back." action="Sign in to Claude" onDone={() => { onSaved(); onCheck(); }} />}
      {!trouble && runner.state !== 'unknown' && <InfoRow label="Runs through" value={VIA[runner.via]} />}
      {spend && <InfoRow label="Spent today" value={`${usd(spend.today)}, ${spend.turns} turns`} />}
      {spend?.average !== undefined && <InfoRow label="7-day average" value={`${usd(spend.average)} a day`} />}
    </FormGroup>
  );
}

const MATCHED = throughDoor ? 'phone' : 'Mac';
const THEMES = [{ value: 'system', label: `Match ${MATCHED}` }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] as const;

function AppearanceGroup() {
  const theme = useTheme();
  return (
    <FormGroup title="Appearance">
      <FormRow label="Theme" description={`Match ${MATCHED} follows your ${MATCHED}'s light or dark setting.`}>
        <Segmented label="Theme" options={THEMES} value={theme} onChange={chooseTheme} />
      </FormRow>
    </FormGroup>
  );
}

export type SettingsProps = { side: SideParts; talkBar?: ReactNode; section: Section; onSection: (next: Section) => void; talkUsed?: number | undefined; settings: SettingsState; runner: Runner; checking: boolean; onCheck: () => void; onWelcome?: (mode: 'preview' | 'review' | 'setup') => void };

export type { Section };

function WelcomeGroup({ onWelcome }: { onWelcome: NonNullable<SettingsProps['onWelcome']> }) {
  return (
    <FormGroup title="Welcome">
      <FormRow label="Review open work" description="Choose accounts to check for unfinished commitments in a private chat.">
        <Button onClick={() => onWelcome('review')}>Review</Button>
      </FormRow>
      <FormRow label="Finish setup" description="Check where Kage reaches you and test notifications.">
        <Button onClick={() => onWelcome('setup')}>Set up</Button>
      </FormRow>
      <FormRow label="Show the welcome again" description="Go through the first-run steps again. Nothing is saved.">
        <Button onClick={() => onWelcome('preview')}>Show</Button>
      </FormRow>
    </FormGroup>
  );
}

export function SectionPage({ section, settings, runner, checking, onCheck, onWelcome, talkUsed }: Omit<SettingsProps, 'side' | 'talkBar' | 'onSection'>) {
  const { view, saving, change, forget, retry } = settings, more = { options: view.options, onSaved: () => void retry() };
  const phone = usePhone(), here = throughDoor && <DeviceAlerts who={shownName(view.kageName)} on={view.notifications} />;
  const away = <ComputerOnly><ChannelGroup view={view} change={change} saving={saving} /><AwayGroup {...more} /></ComputerOnly>;
  switch (section) {
    case 'you': return <ComputerOnly><ProfileGroup key={`p:${view.ownerName}:${view.phone}`} view={view} change={change} saving={saving} /><FactsGroup view={view} forget={forget} /></ComputerOnly>;
    case 'kage': return <ComputerOnly><ShadowGroup key={`s:${view.kageName}`} view={view} change={change} saving={saving} /><ClaudeGroup view={view} runner={runner} checking={checking} onCheck={onCheck} onSaved={more.onSaved} /><ClaudeToken {...more} /><RunningGroup onSaved={more.onSaved} /><PrivacyGroup {...more} /></ComputerOnly>;
    case 'work': return <ComputerOnly><WorkGroups {...more} /></ComputerOnly>;
    case 'alerts': return throughDoor && phone ? here : <>{here}{away}</>;
    case 'voice': return <VoiceGroup view={view} change={change} saving={saving} used={talkUsed} />;
    case 'look': return <><AppearanceGroup />{onWelcome && <WelcomeGroup onWelcome={onWelcome} />}</>;
  }
}

export const claudeTrouble = (runner: Runner, view: SettingsView) => runner.state === 'failing' || view.signedIn === false;

export function SettingsGate({ settings, children }: { settings: SettingsState; children: ReactNode }) {
  const { loaded, loadFailed, retry, why } = settings;
  return (
    <>
      {why && <Banner>{why}</Banner>}
      {!loaded && <Skeleton lines={[60, 80, 70]} />}
      {loaded && loadFailed && <Banner>Could not load your settings. Nothing was changed. <Button size="small" onClick={() => void retry()}>Try again</Button></Banner>}
      {loaded && !loadFailed && children}
    </>
  );
}

export const SavedNote = ({ settings }: { settings: SettingsState }) => <p aria-live="polite" className={styles.saved}>{settings.saving ? 'Saving…' : settings.savedNote}</p>;

export function Settings({ side, talkBar, section, onSection, ...page }: SettingsProps) {
  const { view } = page.settings;
  const [byKeys, setByKeys] = useState(false), [way, setWay] = useState<'on' | 'back'>('on');
  const top = useRef<HTMLDivElement>(null);
  const tabs = SECTIONS.map(t => ({ id: t.id, label: t.id === 'kage' ? shownName(view.kageName) : t.label, count: t.id === 'kage' && claudeTrouble(page.runner, view) ? 1 : 0 }));
  const show = (next: Section, keys: boolean) => { const at = (id: Section) => tabs.findIndex(t => t.id === id); setWay(at(next) < at(section) ? 'back' : 'on'); onSection(next); setByKeys(keys); top.current?.closest('[data-scroller]')?.scrollTo({ top: 0 }); };
  return (
    <Shell side={side} title="Settings" sub={`${shownName(view.kageName)} on ${there('this Mac')}`} composer={talkBar}>
      <FormPage>
        <SettingsGate settings={page.settings}>
          <div ref={top} className={styles.tabBar}>
            <Tabs label="Settings sections" tabs={tabs} current={section} onChange={show} focused={byKeys} />
            <SavedNote settings={page.settings} />
          </div>
          <div key={section} role="tabpanel" aria-label={tabs.find(t => t.id === section)?.label} className={styles.pane} data-way={way}>
            <SectionPage section={section} {...page} />
          </div>
        </SettingsGate>
      </FormPage>
    </Shell>
  );
}
