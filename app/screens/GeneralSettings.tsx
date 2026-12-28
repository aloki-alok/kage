import { useEffect, useState } from 'react';
import { Button } from '../design/Button.tsx';
import { FoldRow, FormGroup, FormRow } from '../design/Form.tsx';
import { Segmented } from '../design/Segmented.tsx';
import { TextField } from '../design/TextField.tsx';
import { cleanPhone, phoneProblem } from '../design/firstrun.ts';
import { chooseTheme } from '../host/theme.ts';
import { useTheme } from '../host/use-prefs.ts';
import { CALLS_GUIDE } from '../hub-client/connectors.ts';
import { throughDoor } from '../hub-client/door.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { e164, type SettingsView } from '../hub-client/settings.ts';
import { useDraft } from './use-draft.ts';
import type { SettingsState } from './useSettings.ts';
import styles from './Settings.module.css';

type Change = SettingsState['change'];

function ProfileGroup({ view, change }: { view: SettingsView; change: Change }) {
  const [phone, setPhone, sendingPhone] = useDraft(view.phone);
  const [name, setName, sendingName] = useDraft(view.ownerName ?? '');
  const bad = phoneProblem(phone);
  const saveName = () => { const next = name.trim(); if (!next) return setName(view.ownerName ?? ''); if (next !== view.ownerName) sendingName(next, change({ name: next }, v => ({ ...v, ownerName: next }))); };
  const savePhone = () => { if (!bad && phone !== view.phone) sendingPhone(phone, change({ phone: e164(phone) }, v => ({ ...v, phone: e164(phone) }))); };
  return (
    <FormGroup>
      <FormRow label="Your name">
        <TextField label="Your name" value={name} maxLength={80} onChange={e => setName(e.target.value)} onBlur={saveName} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
      <FormRow label="Your phone" info="You get a call only when something is down." description={!view.calls && <>Calls are not set up. <a href={CALLS_GUIDE} target="_blank" rel="noopener">See how</a></>} below={bad && <p className={styles.bad} role="alert">{bad}</p>}>
        <TextField label="Your phone number" type="tel" inputMode="tel" autoComplete="tel" placeholder="+1 555 010 0000" bad={Boolean(bad)} value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} onBlur={savePhone} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
    </FormGroup>
  );
}

const MATCHED = throughDoor ? 'phone' : 'Mac';
const THEMES = [{ value: 'system', label: `Match ${MATCHED}` }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }] as const;

export function AppearanceGroup() {
  const theme = useTheme();
  return (
    <FormGroup>
      <FormRow label="Theme">
        <Segmented label="Theme" options={THEMES} value={theme} onChange={chooseTheme} />
      </FormRow>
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

export type OpenSetup = (mode: 'review' | 'setup') => void;

function MoreGeneral({ onWelcome }: { onWelcome: OpenSetup }) {
  return (
    <FormGroup>
      <FoldRow label="More options">
        <FormRow label="Review open work"><Button size="small" onClick={() => onWelcome('review')}>Review</Button></FormRow>
        <FormRow label="Finish setup"><Button size="small" onClick={() => onWelcome('setup')}>Set up</Button></FormRow>
      </FoldRow>
    </FormGroup>
  );
}

export function GeneralPage({ view, change, forget, onWelcome }: { view: SettingsView; change: Change; forget: (key: string) => Promise<void>; onWelcome?: OpenSetup }) {
  return (
    <>
      <ProfileGroup view={view} change={change} />
      {!throughDoor && <AppearanceGroup />}
      <FactsGroup view={view} forget={forget} />
      {onWelcome && <MoreGeneral onWelcome={onWelcome} />}
    </>
  );
}
