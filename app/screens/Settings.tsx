import { ComputerOnly } from './ComputerOnly.tsx';
import { there } from '../hub-client/computer.ts';
import { SECTIONS, type Section } from './settings-sections.ts';
import { throughDoor } from '../hub-client/door.ts';
import { ALERT_PREVIEWS, writePref } from '../host/prefs.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { usePref, useTheme } from '../host/use-prefs.ts';
import { usePhone } from '../design/phone.ts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Mark, type MarkKind } from '../design/Mark.tsx';
import { Button } from '../design/Button.tsx';
import { Banner, Skeleton } from '../design/Feedback.tsx';
import { FormGroup, FormPage, FormRow, InfoRow } from '../design/Form.tsx';
import { Segmented } from '../design/Segmented.tsx';
import { Tabs } from '../design/Tabs.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import { NAME_MAX, cleanName, cleanPhone, phoneProblem } from '../design/firstrun.ts';
import { e164, type Channel, type SettingsView } from '../hub-client/settings.ts';
import type { Runner } from '../hub-client/health.ts';
import { sinceLabel } from '../hub-client/age-label.ts';
import { PhoneSection } from './PhoneSection.tsx';
import { useDraft } from './use-draft.ts';
import { useConnectorOn } from './useConnectorOn.ts';
import { usd, useSpend } from './Details.tsx';
import type { SettingsState } from './useSettings.ts';
import { chooseTheme } from '../host/theme.ts';
import { useNotificationSetup } from './useNotificationSetup.ts';
import { MailWatch } from './MailWatch.tsx';
import { RunRow } from './Options.tsx';
import { AwayGroup, CheckRow, MoreOptions, PrivacyGroup, UpkeepRows, WorkGroups, WorkMore } from './WorkSettings.tsx';
import { PermissionsGroup } from './PermissionsGroup.tsx';
import { VoiceGroup } from './VoiceSettings.tsx';
import styles from './Settings.module.css';

const VIA: Record<'sdk' | 'panes', string> = { sdk: 'Agent SDK, with the Kage plugin', panes: 'Terminal panes' };

export function runnerState(runner: Runner, now: number): { mark: MarkKind; state: string; line: string } {
  switch (runner.state) {
    case 'unknown': return { mark: 'pause', state: 'Not known', line: 'This Kage does not report runs yet.' };
    case 'unchecked': return { mark: 'idle', state: 'Not checked yet', line: '' };
    case 'ready': return { mark: 'done', state: 'Working', line: `Last answered ${sinceLabel(runner.at, now)}.` };
    case 'failing': return { mark: 'failed', state: 'Not working', line: `${runner.fix} Failing since ${sinceLabel(runner.since, now)}.` };
  }
}

type Change = SettingsState['change'];

const CHANNELS = [{ value: 'app', label: 'This app' }, { value: 'slack', label: 'Slack DM' }] as const;

function ProfileGroup({ view, change }: { view: SettingsView; change: Change }) {
  const [phone, setPhone] = useDraft(view.phone);
  const [name, setName] = useDraft(view.ownerName ?? '');
  const bad = phoneProblem(phone);
  const saveName = () => { const next = name.trim(); if (!next) return setName(view.ownerName ?? ''); if (next && next !== view.ownerName) void change({ name: next }, v => ({ ...v, ownerName: next })); };
  const savePhone = () => { if (!bad && phone !== view.phone) void change({ phone: e164(phone) }, v => ({ ...v, phone: e164(phone) })); };
  return (
    <FormGroup>
      <FormRow label="Your name">
        <TextField label="Your name" value={name} maxLength={80} onChange={e => setName(e.target.value)} onBlur={saveName} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
      <FormRow label="Your phone" description={view.calls ? 'Called only when something is down' : 'Saved for later. Calls are not set up.'} below={bad && <p className={styles.bad} role="alert">{bad}</p>}>
        <TextField label="Your phone number" type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 555 010 0000" bad={Boolean(bad)} value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} onBlur={savePhone} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
    </FormGroup>
  );
}

function NotifyPermissionRow({ who, phone = false }: { who: string; phone?: boolean }) {
  const check = useNotificationSetup(false, who, phone);
  return (
    <FormRow label={phone ? 'Notifications' : check.native ? 'Mac notifications' : 'Browser notifications'} description={(check.blocked || check.test !== 'idle') && check.hint}>
      {check.showSettings && <Button size="small" onClick={check.settings}>Open Settings</Button>}
      {!check.blocked && <Button size="small" busy={check.test === 'busy'} onClick={check.send}>{check.label}</Button>}
    </FormRow>
  );
}

const WAITING_LABELS: Record<string, string> = { channel: 'Questions channel', notifications: 'Notifications', gmailWatch: 'Mail watch', name: 'Your name', phone: 'Phone', kageName: 'Kage name' };

function PreviewsRow() {
  const previews = usePref(ALERT_PREVIEWS) === 'on';
  return (
    <FormRow label="Message previews" description="Shows text on your lock screen">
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

function ChannelGroup({ view, change }: { view: SettingsView; change: Change }) {
  const slackOff = useConnectorOn('slack') === false && view.channel === 'slack' && 'Slack is not connected.';
  const awayUntil = view.away.until ? new Date(view.away.until).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <FormGroup>
      <FormRow short label="Questions go to" description={slackOff}>
        <Segmented label="Questions go to" options={CHANNELS} value={view.channel} onChange={(channel: Channel) => void change({ channel }, v => ({ ...v, channel }))} />
      </FormRow>
      <FormRow label="Notifications">
        <Switch label="Notifications" checked={view.notifications} onChange={notifications => void change({ notifications }, v => ({ ...v, notifications }))} />
      </FormRow>
      {!throughDoor && view.notifications && <PreviewsRow />}
      {!throughDoor && <NotifyPermissionRow who={shownName(view.kageName)} />}
      <MailWatch settings={{ view, change }} />
      {view.away.on && <FormRow label="Away" description={awayUntil && `Until ${awayUntil}`} />}
    </FormGroup>
  );
}

const SURE_MS = 5000;

function Forget({ label, onForget }: { label: string; onForget: () => Promise<unknown> }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const off = setTimeout(() => setSure(false), SURE_MS);
    return () => clearTimeout(off);
  }, [sure]);
  return <Button size="small" tone={sure ? 'destructive' : undefined} aria-label={sure ? `Yes, forget ${label}` : `Forget ${label}`} onBlur={() => setSure(false)} onClick={() => (sure ? void onForget() : setSure(true))}>{sure ? 'Yes, forget' : 'Forget'}</Button>;
}

function FactsGroup({ view, forget }: { view: SettingsView; forget: (key: string) => Promise<void> }) {
  return (
    <FormGroup title={`What ${shownName(view.kageName)} knows`}>
      {view.facts.length === 0 && <FormRow label="Nothing yet" />}
      {view.facts.map(f => (
        <FormRow key={f.key} label={f.label}>
          <span className={styles.fact}>{f.value}</span>
          <Forget label={f.label} onForget={() => forget(f.key)} />
        </FormRow>
      ))}
    </FormGroup>
  );
}

function ShadowGroup({ view, change }: { view: SettingsView; change: Change }) {
  const [name, setName] = useDraft(view.kageName);
  const save = () => { if (!name) return setName(view.kageName); if (name !== view.kageName) void change({ kageName: name }, v => ({ ...v, kageName: name })); };
  return (
    <FormGroup>
      <FormRow label="Name">
        <TextField label="Your shadow's name" value={name} maxLength={NAME_MAX} onChange={e => setName(cleanName(e.target.value))} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
    </FormGroup>
  );
}

type CodeProps = { view: SettingsView; runner: Runner; checking: boolean; onCheck: () => void; onSaved: () => void };

function ClaudeGroup({ view, runner, checking, onCheck, onSaved }: CodeProps) {
  const spend = useSpend(), signedOut = view.signedIn === false, now = runnerState(runner, Date.now());
  const ownToken = view.options.some(o => o.key === 'claudeToken' && o.saved);
  const loggedOut = signedOut || (runner.state === 'failing' && runner.cause === 'signed-out');
  const said = ownToken ? "Replace Kage's Claude token in More options." : 'Sign in, then send your message again.';
  const { mark, state, line } = loggedOut ? { mark: 'failed' as const, state: 'Signed out', line: said } : now;
  const canSignIn = !ownToken && loggedOut;
  const trouble = signedOut || runner.state === 'failing';
  return (
    <FormGroup title="Claude Code">
      {runner.state === 'unknown' && !loggedOut ? <RunRow run="update" label={state} description={line} action="Update" onDone={() => { onSaved(); onCheck(); }} /> : (
        <FormRow lead={mark === 'idle' ? undefined : <Mark kind={mark} />} label={state} description={line} tone={trouble ? 'trouble' : undefined}>
          <Button size="small" busy={checking} onClick={onCheck}>Check again</Button>
        </FormRow>
      )}
      {canSignIn && <RunRow run="claude-sign-in" label="Claude sign-in" description="Opens your browser" action="Sign in to Claude" onDone={() => { onSaved(); onCheck(); }} />}
      {spend && <InfoRow label="Spent today" value={usd(spend.today)} />}
    </FormGroup>
  );
}

function ClaudeDetails({ runner }: { runner: Runner }) {
  const spend = useSpend();
  return (
    <>
      {runner.state !== 'unknown' && runner.state !== 'failing' && <InfoRow label="Runs through" value={VIA[runner.via]} />}
      {spend && <InfoRow label="Turns today" value={spend.turns} />}
      {spend?.average !== undefined && <InfoRow label="7-day average" value={`${usd(spend.average)} a day`} />}
    </>
  );
}

const MATCHED = throughDoor ? 'phone' : 'Mac';
const THEMES = [{ value: 'system', label: `Match ${MATCHED}` }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] as const;

function AppearanceGroup() {
  const theme = useTheme();
  return (
    <FormGroup>
      <FormRow label="Theme">
        <Segmented label="Theme" options={THEMES} value={theme} onChange={chooseTheme} />
      </FormRow>
    </FormGroup>
  );
}

export type SettingsProps = { side: SideParts; talkBar?: ReactNode; section: Section; onConnectors?: () => void; onSection: (next: Section) => void; talkUsed?: number | undefined; settings: SettingsState; runner: Runner; checking: boolean; onCheck: () => void; onWelcome?: (mode: 'preview' | 'review' | 'setup') => void };

export type { Section };

function SetupGroup({ onConnectors, onWelcome }: Pick<SettingsProps, 'onConnectors' | 'onWelcome'>) {
  return onConnectors && (
    <FormGroup>
      <FormRow label="Connectors" description="Slack, GitHub, Chrome and more"><Button size="small" onClick={onConnectors}>Open</Button></FormRow>
      {onWelcome && <FormRow label="Finish setup"><Button size="small" onClick={() => onWelcome('setup')}>Set up</Button></FormRow>}
    </FormGroup>
  );
}

function WelcomeGroup({ onWelcome }: { onWelcome: NonNullable<SettingsProps['onWelcome']> }) {
  return (
    <FormGroup>
      <FormRow label="Review open work"><Button size="small" onClick={() => onWelcome('review')}>Review</Button></FormRow>
      <FormRow label="Replay welcome"><Button size="small" onClick={() => onWelcome('preview')}>Show</Button></FormRow>
    </FormGroup>
  );
}

export function SectionPage({ section, settings, runner, checking, onCheck, onWelcome, onConnectors, talkUsed }: Omit<SettingsProps, 'side' | 'talkBar' | 'onSection'>) {
  const { view, change, forget, retry } = settings, more = { options: view.options, onSaved: () => void retry() };
  const phone = usePhone(), here = throughDoor && <DeviceAlerts who={shownName(view.kageName)} on={view.notifications} />;
  const away = <ComputerOnly><ChannelGroup view={view} change={change} /><AwayGroup {...more} /><MoreOptions {...more} groups={['away']} /></ComputerOnly>;
  switch (section) {
    case 'you': return <ComputerOnly><ProfileGroup view={view} change={change} /><SetupGroup onConnectors={onConnectors} onWelcome={onWelcome} /><FactsGroup view={view} forget={forget} /></ComputerOnly>;
    case 'kage': return <ComputerOnly><ShadowGroup view={view} change={change} /><ClaudeGroup view={view} runner={runner} checking={checking} onCheck={onCheck} onSaved={more.onSaved} /><PrivacyGroup {...more} /><CheckRow /><MoreOptions {...more} groups={['claude', 'privacy']}><ClaudeDetails runner={runner} /><UpkeepRows onSaved={more.onSaved} /></MoreOptions></ComputerOnly>;
    case 'work': return <ComputerOnly><WorkGroups {...more} />{!throughDoor && <PermissionsGroup />}<WorkMore {...more} /></ComputerOnly>;
    case 'alerts': return throughDoor && phone ? here : <>{here}{away}</>;
    case 'phone': return throughDoor ? null : <PhoneSection />;
    case 'voice': return <VoiceGroup view={view} change={change} used={talkUsed} />;
    case 'look': return <><AppearanceGroup />{onWelcome && <WelcomeGroup onWelcome={onWelcome} />}</>;
  }
}

export const claudeTrouble = (runner: Runner, view: SettingsView) => runner.state === 'failing' || view.signedIn === false;

export function SettingsGate({ settings, children }: { settings: SettingsState; children: ReactNode }) {
  const { loaded, loadFailed, retry, why, view } = settings;
  return (
    <>
      {!loaded && <Skeleton lines={[60, 80, 70]} />}
      {loaded && loadFailed && <Banner>Could not load your settings. Nothing was changed. <Button size="small" onClick={() => void retry()}>Try again</Button></Banner>}
      {loaded && !loadFailed && view.waiting.length > 0 && <p className={styles.waits} role="status">Starts when {shownName(view.kageName)} is quiet: {view.waiting.map(f => WAITING_LABELS[f] ?? f).join(', ')}.</p>}
      {loaded && !loadFailed && children}
      {why && <div className={styles.trouble} role="alert"><Banner>{why}</Banner></div>}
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
