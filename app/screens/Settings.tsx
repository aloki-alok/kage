import { ALERT_PREVIEWS, readPref, writePref } from '../host/prefs.ts';
import { useEffect, useState, type ReactNode } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Mark, type MarkKind } from '../design/Mark.tsx';
import { Button } from '../design/Button.tsx';
import { Banner, Skeleton } from '../design/Feedback.tsx';
import { FormGroup, FormPage, FormRow, InfoRow } from '../design/Form.tsx';
import { Segmented } from '../design/Segmented.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import { OwnerAvatar, GlyphTile, KageAvatar } from '../design/Avatar.tsx';
import { NAME_MAX, cleanName, cleanPhone, phoneProblem } from '../design/firstrun.ts';
import { e164, type Channel, type SettingsView } from '../hub-client/settings.ts';
import type { Runner } from '../hub-client/health.ts';
import { ageLabel } from '../hub-client/sidebar.ts';
import { usd, useSpend } from './Details.tsx';
import type { SettingsState } from './useSettings.ts';
import { chooseTheme, savedTheme, type Theme } from '../host/theme.ts';
import { useNotificationSetup } from './useNotificationSetup.ts';
import { VoiceGroup } from './VoiceSettings.tsx';
import styles from './Settings.module.css';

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
      <FormRow lead={<OwnerAvatar name={view.ownerName ?? 'You'} size={44} />} label={view.ownerName ?? 'You'} description={`Shown when ${view.kageName} speaks for you`} />
      <FormRow label="Your name">
        <TextField disabled={saving} label="Your name" value={name} maxLength={80} onChange={e => setName(e.target.value)} onBlur={saveName} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
      <FormRow lead={<GlyphTile name="call" />} label="Your phone, for a P0" description="Called only when something is down and you are away." below={bad && <p className={styles.bad} role="alert">{bad}</p>}>
        <TextField disabled={saving} label="Your phone number" type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 555 010 0000" bad={Boolean(bad)} value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} onBlur={savePhone} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
    </FormGroup>
  );
}

function NotifyPermissionRow() {
  const check = useNotificationSetup();
  return (
    <FormRow label={check.native ? 'Mac notifications' : 'Browser notifications'} description={check.hint}>
      {check.showSettings && <Button size="small" onClick={check.settings}>Open Settings</Button>}
      {!check.blocked && <Button size="small" busy={check.test === 'busy'} onClick={check.send}>{check.label}</Button>}
    </FormRow>
  );
}

const WAITING_LABELS: Record<string, string> = { channel: 'Questions channel', notifications: 'Notifications', gmailWatch: 'Mail watch', name: 'Your name', phone: 'Phone', kageName: 'Kage name' };

function ChannelGroup({ view, change, saving }: { view: SettingsView; change: Change; saving?: boolean }) {
  const waiting = view.waiting.length ? ` Waiting to apply: ${view.waiting.map(f => WAITING_LABELS[f] ?? f).join(', ')}.` : '';
  const [previews, setPreviews] = useState(() => readPref(ALERT_PREVIEWS) === 'on');
  const note = (view.channel === 'app' ? 'Asks arrive as notifications. If the app is closed, they go to Slack.' : 'Asks arrive in your direct message with kage. This app still shows every ask.') + waiting;
  const awayUntil = view.away.until ? new Date(view.away.until).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <FormGroup title={`Where ${view.kageName} finds you`}>
      <FormRow label="Questions and results go to" description={note}>
        <Segmented label="Where kage finds you" options={CHANNELS} value={view.channel} disabled={saving} onChange={(channel: Channel) => void change({ channel }, v => ({ ...v, channel }))} />
      </FormRow>
      <FormRow label="Notifications" description="Get alerts for private replies, questions, approvals and problems.">
        <Switch label="Notifications" checked={view.notifications} disabled={saving} onChange={notifications => void change({ notifications }, v => ({ ...v, notifications }))} />
      </FormRow>
      {view.notifications && <FormRow label="Message previews" description="Show reply text and thread titles in notifications on this device. These may appear on the lock screen.">
        <Switch label="Message previews" checked={previews} onChange={on => { writePref(ALERT_PREVIEWS, on ? 'on' : undefined); setPreviews(on); }} />
      </FormRow>}
      <NotifyPermissionRow />
      <FormRow label="Tell me about mail that needs me" description="Kage watches your inbox and messages you when a mail needs an answer.">
        <Switch label="Tell me about mail that needs me" checked={view.gmailWatch} disabled={saving} onChange={gmailWatch => void change({ gmailWatch }, v => ({ ...v, gmailWatch }))} />
      </FormRow>
      {view.away.on && <FormRow label="Away" description={`Kage is away${awayUntil ? ` until ${awayUntil}` : ''}. The stand-in answers simple things; everything else waits for you.`} />}
    </FormGroup>
  );
}

function FactsGroup({ view, forget }: { view: SettingsView; forget: (key: string) => Promise<void> }) {
  const who = view.kageName;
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
      <FormRow lead={<KageAvatar size={44} />} label={view.kageName} description="Its icon shows on every reply" />
      <FormRow label="Name" description="The name your team tags in Slack and GitHub. Applies when kage is quiet.">
        <TextField disabled={saving} label="Your shadow's name" value={name} maxLength={NAME_MAX} onChange={e => setName(cleanName(e.target.value))} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
    </FormGroup>
  );
}

type CodeProps = { view: SettingsView; runner: Runner; checking: boolean; onCheck: () => void };

function ClaudeGroup({ view, runner, checking, onCheck }: CodeProps) {
  const spend = useSpend();
  const { mark, state, line } = runnerState(runner, Date.now());
  const login = view.signedIn === false ? 'Claude Code is signed out. Run claude and sign in.' : `${line} kage uses its own seat, not yours.`;
  return (
    <FormGroup title="Claude Code" more={
      <FormRow lead={<Mark kind={mark} />} label="Claude login" description={login} tone={runner.state === 'failing' || view.signedIn === false ? 'trouble' : undefined}>
        <Button busy={checking} onClick={onCheck}>Check again</Button>
      </FormRow>
    }>
      <InfoRow label="Status" value={state} />
      {runner.state !== 'unknown' && runner.state !== 'failing' && <InfoRow label="Runs through" value={VIA[runner.via]} />}
      {spend && <InfoRow label="Spent today" value={`${usd(spend.today)}, ${spend.turns} turns`} />}
      {spend?.average !== undefined && <InfoRow label="7-day average" value={`${usd(spend.average)} a day`} />}
    </FormGroup>
  );
}

const THEMES = [{ value: 'system', label: 'Match Mac' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] as const;

function AppearanceGroup() {
  const [theme, setTheme] = useState(savedTheme);
  const pick = (next: Theme) => { setTheme(next); chooseTheme(next); };
  return (
    <FormGroup title="Appearance">
      <FormRow label="Theme" description="Match Mac follows your Mac's light or dark setting.">
        <Segmented label="Theme" options={THEMES} value={theme} onChange={pick} />
      </FormRow>
    </FormGroup>
  );
}

type SettingsProps = { side: SideParts; talkBar?: ReactNode; settings: SettingsState; runner: Runner; checking: boolean; onCheck: () => void; onWelcome: (mode: 'preview' | 'review' | 'setup') => void };

const SECTION_VALUES = ['you', 'kage', 'look'] as const;
type Section = (typeof SECTION_VALUES)[number];
const SECTIONS: { value: Section; label: string }[] = [
  { value: 'you', label: 'You' },
  { value: 'kage', label: 'Kage' },
  { value: 'look', label: 'Look' },
];

function useSectionSpy(active: boolean): [Section, (section: Section) => void] {
  const [section, setSection] = useState<Section>('you');
  useEffect(() => {
    if (!active) return;
    const sections = SECTION_VALUES.map(v => document.getElementById(`settings-${v}`)).filter((el): el is HTMLElement => el !== null);
    if (!sections.length) return;
    const watch = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) setSection(entry.target.id.replace('settings-', '') as Section);
    }, { root: sections[0]!.closest('[data-scroller]'), rootMargin: '-10% 0px -75% 0px' });
    sections.forEach(el => watch.observe(el));
    return () => watch.disconnect();
  }, [active]);
  return [section, setSection];
}

function jumpTo(section: Section) {
  const el = document.getElementById(`settings-${section}`);
  if (!el) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}

export function Settings({ side, talkBar, settings, runner, checking, onCheck, onWelcome }: SettingsProps) {
  const { view, loaded, loadFailed, saving, savedNote, retry, why, change, forget } = settings;
  const shown = loaded && !loadFailed;
  const [section, setSection] = useSectionSpy(shown);
  return (
    <Shell side={side} title="Settings" sub={`${view.kageName} on this Mac`} composer={talkBar}>
      <FormPage>
        {why && <Banner>{why}</Banner>}
        {(saving || savedNote) && <p aria-live="polite" className={styles.saved}>{saving ? 'Saving…' : savedNote}</p>}
        {!loaded && <Skeleton lines={[60, 80, 70]} />}
        {loaded && loadFailed && <Banner>Could not load your settings. Nothing was changed. <Button size="small" onClick={() => void retry()}>Try again</Button></Banner>}
        {shown && (
          <>
            <div className={styles.segBar}>
              <Segmented label="Settings sections" options={SECTIONS} value={section} onChange={next => { setSection(next); jumpTo(next); }} />
            </div>
            <div id="settings-you" className={styles.anchor}>
              <ProfileGroup key={`p:${view.ownerName}:${view.phone}`} view={view} change={change} saving={saving} />
              <ShadowGroup key={`s:${view.kageName}`} view={view} change={change} saving={saving} />
              <ChannelGroup view={view} change={change} saving={saving} />
              <FactsGroup view={view} forget={forget} />
            </div>
            <div id="settings-kage" className={styles.anchor}>
              <VoiceGroup view={view} change={change} saving={saving} />
              <ClaudeGroup view={view} runner={runner} checking={checking} onCheck={onCheck} />
            </div>
            <div id="settings-look" className={styles.anchor}>
              <AppearanceGroup />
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
            </div>
          </>
        )}
      </FormPage>
    </Shell>
  );
}
