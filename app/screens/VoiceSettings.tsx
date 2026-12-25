import { there } from '../hub-client/computer.ts';
import { throughDoor } from '../hub-client/door.ts';
import { useState } from 'react';
import { TALK_DEFAULTS } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { FoldRow, FormGroup, FormRow, InfoRow } from '../design/Form.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import type { SettingsPatch, SettingsView } from '../hub-client/settings.ts';
import { checkVoiceHost } from '../hub-client/talk.ts';
import { cue, setCues } from '../host/cues.ts';
import { useCuesOn } from '../host/use-prefs.ts';
import { onMac, talkKeyLabel } from '../host/keys.ts';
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
    <FormRow label="Voice computer" tone={check?.ready === false ? 'trouble' : undefined} description={<span role="status">{status ?? 'SSH name, needs NVIDIA'}</span>}>
      <TextField disabled={saving} label="Voice computer" placeholder="my-pc" value={typed ?? talk.host} maxLength={100} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setTyped(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {talk.host && <Button size="small" disabled={checking} onClick={() => run(talk.host)}>Check</Button>}
    </FormRow>
  );
}

type Extra = { label: string; field: 'folder' | 'model' | 'perHour' | 'keepWarm'; save: (text: string) => SettingsPatch; unit?: string };
const EXTRAS: readonly Extra[] = [
  { label: 'Voice folder', field: 'folder', save: v => ({ talkFolder: v }) },
  { label: 'Talking model', field: 'model', save: v => ({ talkModel: v }) },
  { label: 'Hourly limit', field: 'perHour', save: v => ({ talkPerHour: Number(v) }), unit: 'turns' },
  { label: 'Keep voice ready', field: 'keepWarm', save: v => ({ talkKeepWarm: Number(v) }), unit: 'min' },
];

function ExtraRow({ extra, talk, change, saving }: { extra: Extra; talk: TalkSettings; change: ChangeTalk; saving?: boolean }) {
  const { field, label, unit } = extra, numeric = Boolean(unit), [typed, setTyped] = useState<string>();
  const save = () => {
    const next = typed?.trim();
    setTyped(undefined);
    if (next === undefined || next === String(talk[field])) return;
    if (numeric && !next) return change(extra.save(String(TALK_DEFAULTS[field])), { [field]: TALK_DEFAULTS[field] });
    change(extra.save(next), { [field]: numeric ? Number(next) : next || TALK_DEFAULTS[field] });
  };
  return (
    <FormRow label={label} short={numeric}>
      <TextField disabled={saving} label={unit ? `${label}, ${unit}` : label} placeholder={String(TALK_DEFAULTS[field])} value={typed ?? String(talk[field])} maxLength={200} inputMode={numeric ? 'numeric' : 'text'} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setTyped(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {unit && <span aria-hidden="true">{unit}</span>}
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
  const { talk } = view, set = talkChanger(change);
  return (
    <FormGroup>
      {!throughDoor && <FormRow label="Talk out loud" description={`Transcribed on ${there('this Mac')}`}>
        <Switch label="Talk out loud" checked={talk.on} disabled={saving} onChange={on => set({ talkOn: on }, { on })} />
      </FormRow>}
      {talk.on && <>
        <FormRow label="Speaking speed"><PaceChoice /></FormRow>
        <FormRow label="Voice" description={!talk.host && 'Others need a voice computer'} flush below={<VoiceChoice talk={talk} change={set} saving={saving} />} />
        <FormRow short label="Language" description={talk.language === 'hi_IN' && 'Hindi uses the Mac voice'}><LanguageChoice talk={talk} change={set} /></FormRow>
        <FoldRow label="More options">
          <FormRow label="Sound effects"><SoundEffects /></FormRow>
          {!throughDoor && <>
            <VoiceComputer view={view} change={change} saving={saving} />
            {EXTRAS.map(extra => <ExtraRow key={extra.field} extra={extra} talk={talk} change={set} saving={saving} />)}
            <InfoRow label="Mute shortcut" value={talkKeyLabel('mute', mac)} />
            <InfoRow label="Hang up shortcut" value={talkKeyLabel('hangup', mac)} />
          </>}
          {used !== undefined && <InfoRow label="Tokens this talk" value={used.toLocaleString('en-US')} />}
        </FoldRow>
      </>}
    </FormGroup>
  );
}
