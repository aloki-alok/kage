import { there } from '../hub-client/computer.ts';
import { throughDoor } from '../hub-client/door.ts';
import { useState } from 'react';
import { TALK_DEFAULTS } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow, InfoRow } from '../design/Form.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import type { SettingsPatch, SettingsView } from '../hub-client/settings.ts';
import { checkVoiceHost } from '../hub-client/talk.ts';
import { cue, setCues } from '../host/cues.ts';
import { useCuesOn } from '../host/use-prefs.ts';
import { onMac, talkKeyLabel } from '../host/keys.ts';
import { usePhone } from '../design/phone.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { LanguageChoice, PaceChoice, VoiceChoice, talkChanger, type ChangeTalk, type TalkSettings } from './VoiceChoices.tsx';
import type { SettingsState } from './useSettings.ts';

type Props = { view: SettingsView; change: SettingsState['change']; saving?: boolean };
type Check = { host: string; ready?: boolean; why?: string };

function useHostCheck() {
  const [check, setCheck] = useState<Check>();
  const run = (host: string) => {
    setCheck({ host });
    const show = (got: { ready: boolean; why?: string }) => setCheck(now => (now?.host === host ? { host, ...got } : now));
    void checkVoiceHost(host).then(show, (e: Error) => show({ ready: false, why: e.message }));
  };
  return { check, run, clear: () => setCheck(undefined) };
}

function VoiceComputer({ view: { talk }, change, saving }: Props) {
  const [typed, setTyped] = useState<string>();
  const { check, run, clear } = useHostCheck();
  const save = () => {
    const next = typed?.trim();
    setTyped(undefined);
    if (next === undefined || next === talk.host) return;
    clear();
    void change({ talkHost: next }, v => ({ ...v, talk: { ...v.talk, host: next } }));
    if (next) run(next);
  };
  const checking = check !== undefined && check.ready === undefined;
  const status = !check ? undefined : checking ? `Checking ${check.host}` : check.ready ? `${check.host} is ready.` : check.why;
  return (
    <FormRow label="Voice computer" tone={check?.ready === false ? 'trouble' : undefined} description={<span role="status">{status ?? 'Runs every voice but Mac. Type the name you use with ssh, such as my-pc. It needs an NVIDIA graphics card.'}</span>}>
      <TextField disabled={saving} label="Voice computer" placeholder="my-pc" value={typed ?? talk.host} maxLength={100} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setTyped(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {talk.host && <Button size="small" disabled={checking} onClick={() => run(talk.host)}>Check</Button>}
    </FormRow>
  );
}

type Extra = { label: string; about: string; field: 'folder' | 'model' | 'perHour' | 'keepWarm'; save: (text: string) => SettingsPatch; numeric?: boolean };
const EXTRAS: readonly Extra[] = [
  { label: 'Voice folder', about: 'The folder on the voice computer that holds the voice.', field: 'folder', save: v => ({ talkFolder: v }) },
  { label: 'Talking model', about: 'The Claude model that talks with you. Your tasks run on the usual model.', field: 'model', save: v => ({ talkModel: v }) },
  { label: 'Hourly limit', about: 'How many things you may say in an hour.', field: 'perHour', save: v => ({ talkPerHour: Number(v) }), numeric: true },
  { label: 'Keep the voice ready', about: 'Minutes the voice computer stays ready after a talk. Then its graphics memory is freed.', field: 'keepWarm', save: v => ({ talkKeepWarm: Number(v) }), numeric: true },
];

function ExtraRow({ extra, talk, change, saving }: { extra: Extra; talk: TalkSettings; change: ChangeTalk; saving?: boolean }) {
  const { field, label, about, numeric } = extra, [typed, setTyped] = useState<string>();
  const save = () => {
    const next = typed?.trim();
    setTyped(undefined);
    if (next === undefined || next === String(talk[field])) return;
    if (numeric && !next) return change(extra.save(String(TALK_DEFAULTS[field])), { [field]: TALK_DEFAULTS[field] });
    change(extra.save(next), { [field]: numeric ? Number(next) : next || TALK_DEFAULTS[field] });
  };
  return (
    <FormRow label={label} description={about}>
      <TextField disabled={saving} label={label} placeholder={String(TALK_DEFAULTS[field])} value={typed ?? String(talk[field])} maxLength={200} inputMode={numeric ? 'numeric' : 'text'} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setTyped(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </FormRow>
  );
}

function SoundEffects() {
  const on = useCuesOn();
  const change = (next: boolean) => { setCues(next); if (next) cue('sent'); };
  return <Switch label="Sound effects" checked={on} onChange={change} />;
}

const mac = onMac(navigator);

export function VoiceGroup({ view, change, saving, used }: Props & { used?: number | undefined }) {
  const { talk } = view, set = talkChanger(change), [more, setMore] = useState(false);
  const name = shownName(view.kageName, usePhone());
  return (
    <FormGroup title="Voice" note={`A new voice or speed works at once, even during a talk. A new language or computer starts with your next talk. The microphone is the one your ${throughDoor ? 'phone' : 'Mac'} uses.`}>
      {!throughDoor && <FormRow label="Talk out loud" description={`Shows a call button in the message box. Your speech is turned into text on ${there('this Mac')}, and ${name} answers through Claude.`}>
        <Switch label="Talk out loud" checked={talk.on} disabled={saving} onChange={on => set({ talkOn: on }, { on })} />
      </FormRow>}
      {talk.on && <>
        <FormRow label="Speaking speed" description="How fast the voice speaks. The pitch stays the same."><PaceChoice /></FormRow>
        <FormRow label={`${name}'s voice`} description={talk.host ? 'Press play to hear one. Aiden and Ryan are made for English, and the others have an accent.' : `Every voice but Mac needs a voice computer. Until you add one ${throughDoor ? 'on your computer' : 'below'}, you hear the Mac voice.`} flush below={<VoiceChoice talk={talk} change={set} saving={saving} />} />
        <FormRow label="Language" description="The language you speak and hear. Hindi always uses the Mac voice."><LanguageChoice talk={talk} change={set} /></FormRow>
        <FormRow label="Sound effects" description="Soft taps when a call starts, ends or is muted."><SoundEffects /></FormRow>
        {!throughDoor && <>
        <VoiceComputer view={view} change={change} saving={saving} />
        <FormRow label="More options" description="The voice folder, talking model and limits."><Button size="small" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide' : 'Show'}</Button></FormRow>
        {more && EXTRAS.map(extra => <ExtraRow key={extra.field} extra={extra} talk={talk} change={set} saving={saving} />)}
        <InfoRow label="Mute shortcut" value={talkKeyLabel('mute', mac)} />
        <InfoRow label="Hang up shortcut" value={talkKeyLabel('hangup', mac)} />
        </>}
        {used !== undefined && <InfoRow label="Tokens used in this talk" value={used.toLocaleString('en-US')} />}
      </>}
    </FormGroup>
  );
}
