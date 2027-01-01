import { there } from '../hub-client/computer.ts';
import { throughDoor } from '../hub-client/door.ts';
import { useState } from 'react';
import { HINDI_AND_ENGLISH, TALK_DEFAULTS } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { FoldRow, FormGroup, FormRow, InfoRow } from '../design/Form.tsx';
import { Select } from '../design/Select.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import { keepWarmChoices, modelChoices } from '../hub-client/options.ts';
import type { SettingsPatch, SettingsView } from '../hub-client/settings.ts';
import { checkVoiceHost } from '../hub-client/talk.ts';
import { cue, setCues } from '../host/cues.ts';
import { useCuesOn } from '../host/use-prefs.ts';
import { onMac, talkKeyLabel } from '../host/keys.ts';
import { LanguageChoice, PaceChoice, VoiceChoice, talkChanger, type ChangeTalk, type TalkSettings } from './VoiceChoices.tsx';
import { OnlyMeRow } from './OnlyMe.tsx';
import type { SettingsState } from './useSettings.ts';

type Props = { view: SettingsView; change: SettingsState['change'] };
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

function VoiceComputer({ view: { talk }, change }: Props) {
  const [typed, setTyped] = useState<string>();
  const { check, run, clear } = useHostCheck();
  const save = () => {
    const next = typed?.trim();
    setTyped(undefined);
    if (next === undefined || next === talk.host) return;
    clear();
    void change({ talkHost: next }, v => ({ ...v, talk: { ...v.talk, host: next } })).then(ok => { if (!ok) setTyped(now => now ?? next); });
    if (next) run(next);
  };
  const checking = check !== undefined && check.ready === undefined;
  const status = !check ? undefined : checking ? `Checking ${check.host}` : check.ready ? `${check.host} is on and has the voices` : check.why;
  return (
    <FormRow label="Voice computer" tone={check?.ready === false ? 'trouble' : undefined} info={`Makes the natural voices, such as Aiden. It needs an NVIDIA graphics card, and ${there('this Mac')} must reach it over SSH. Check tests that Kage can reach it and that the voices are there. When it is off, the Mac speaks instead.`} description={status && <span role="status">{status}</span>}>
      <TextField label="Voice computer" placeholder="my-pc" value={typed ?? talk.host} maxLength={100} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setTyped(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {talk.host && <Button size="small" busy={checking} onClick={() => run(talk.host)}>Check</Button>}
    </FormRow>
  );
}

type Extra = { label: string; field: 'folder' | 'perHour'; save: (text: string) => SettingsPatch; unit?: string; info: string };
const EXTRAS: readonly Extra[] = [
  { label: 'Voice folder', field: 'folder', save: v => ({ talkFolder: v }), info: 'The folder on the voice computer that holds the voices.' },
  { label: 'Hourly limit', field: 'perHour', save: v => ({ talkPerHour: Number(v) }), unit: 'turns', info: 'The most replies Kage gives in one hour of talking. Each reply uses Claude, so this stops a forgotten call or a TV from using a lot. Raise it if you reach it.' },
];

function ExtraRow({ extra, talk, change }: { extra: Extra; talk: TalkSettings; change: ChangeTalk }) {
  const { field, label, unit, info } = extra, numeric = Boolean(unit), [typed, setTyped] = useState<string>();
  const save = () => {
    const next = typed?.trim();
    setTyped(undefined);
    if (next === undefined || next === String(talk[field])) return;
    if (numeric && !next) return change(extra.save(String(TALK_DEFAULTS[field])), { [field]: TALK_DEFAULTS[field] });
    change(extra.save(next), { [field]: numeric ? Number(next) : next || TALK_DEFAULTS[field] });
  };
  return (
    <FormRow label={label} short={numeric} info={info}>
      <TextField label={label} unit={unit} placeholder={String(TALK_DEFAULTS[field])} value={typed ?? String(talk[field])} maxLength={200} inputMode={numeric ? 'numeric' : 'text'} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setTyped(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </FormRow>
  );
}

function ModelRow({ talk, change }: { talk: TalkSettings; change: ChangeTalk }) {
  return (
    <FormRow short label="Talking model" info="The model that answers you in a call: Claude, by Anthropic. Sonnet is the usual one.">
      <Select label="Talking model" options={modelChoices(talk.model)} value={talk.model} onChange={model => change({ talkModel: model }, { model })} />
    </FormRow>
  );
}

function KeepReadyRow({ talk, change }: { talk: TalkSettings; change: ChangeTalk }) {
  return (
    <FormRow short label="Keep voice ready" info="How long the voice stays loaded after a call, so the next call starts faster. After that, the voice computer frees its graphics card.">
      <Select label="Keep voice ready" options={keepWarmChoices(talk.keepWarm)} value={String(talk.keepWarm)} onChange={min => change({ talkKeepWarm: Number(min) }, { keepWarm: Number(min) })} />
    </FormRow>
  );
}

function SoundEffects() {
  const on = useCuesOn();
  const change = (next: boolean) => { setCues(next); if (next) cue('sent'); };
  return <Switch label="Sound effects" checked={on} onChange={change} />;
}

const mac = onMac(navigator);

export function VoiceGroup({ view, change }: Props) {
  const { talk } = view, set = talkChanger(change);
  return (
    <FormGroup>
      {talk.needsMac ? <InfoRow label="Talk out loud" value="Needs a Mac" /> : !throughDoor && <FormRow label="Talk out loud" info={`Your speech is turned into text on ${there('this Mac')}. Only the text goes to Claude.`}>
        <Switch label="Talk out loud" checked={talk.on} onChange={on => set({ talkOn: on }, { on })} />
      </FormRow>}
      {talk.on && <>
        <FormRow label="Voice" info={`The Mac voices are Supertonic, a small voice model that runs on ${there('this Mac')}, with Apple's voice as the backup. Aiden and Serena are Qwen3-TTS, a free voice model by Alibaba's Qwen team. They are made on your voice computer, so what Kage says is not sent to a voice company.`} description={!talk.host && 'Aiden and Serena need a voice computer'} flush below={<VoiceChoice talk={talk} change={set} />} />
        {!throughDoor && <VoiceComputer view={view} change={change} />}
        <OnlyMeRow />
        <FormRow label="Speaking speed"><PaceChoice /></FormRow>
        <FormRow short label="Language" description={talk.language === HINDI_AND_ENGLISH ? 'Both use the Mac voice' : talk.language === 'hi_IN' && 'Hindi uses the Mac voice'}><LanguageChoice talk={talk} change={set} /></FormRow>
        <FoldRow label="More options">
          <FormRow label="Sound effects"><SoundEffects /></FormRow>
          {!throughDoor && <>
            <ModelRow talk={talk} change={set} />
            <KeepReadyRow talk={talk} change={set} />
            {EXTRAS.map(extra => <ExtraRow key={extra.field} extra={extra} talk={talk} change={set} />)}
            <InfoRow label="Mute shortcut" value={talkKeyLabel('mute', mac)} />
            <InfoRow label="Hang up shortcut" value={talkKeyLabel('hangup', mac)} />
          </>}
        </FoldRow>
      </>}
    </FormGroup>
  );
}
