import { useState } from 'react';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { Segmented } from '../design/Segmented.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import type { SettingsView } from '../hub-client/settings.ts';
import { checkVoiceHost } from '../hub-client/talk.ts';
import type { SettingsState } from './useSettings.ts';

const VOICES = [{ value: 'mac', label: 'Mac' }, { value: 'aiden', label: 'Aiden' }, { value: 'ryan', label: 'Ryan' }] as const;
const SPEEDS = [{ value: 'fast', label: 'Fast' }, { value: 'smart', label: 'Smart' }] as const;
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
    <FormRow label="Voice computer" tone={check?.ready === false ? 'trouble' : undefined} description={<span role="status">{status ?? 'Runs Aiden and Ryan. Type the name you use with ssh, such as my-pc. It needs an NVIDIA graphics card.'}</span>}>
      <TextField disabled={saving} label="Voice computer" placeholder="my-pc" value={typed ?? talk.host} maxLength={100} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setTyped(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {talk.host && <Button size="small" disabled={checking} onClick={() => run(talk.host)}>Check</Button>}
    </FormRow>
  );
}

export function VoiceGroup({ view, change, saving }: Props) {
  const { talk } = view;
  return (
    <FormGroup title="Voice" note="Speed changes at once. The voice changes the next time you start talking.">
      <FormRow label="Talk out loud" description={`Shows a microphone in the message box. Your speech is turned into text on this Mac, and ${view.kageName} answers through Claude.`}>
        <Switch label="Talk out loud" checked={talk.on} disabled={saving} onChange={on => void change({ talkOn: on }, v => ({ ...v, talk: { ...v.talk, on } }))} />
      </FormRow>
      {talk.on && <>
        <FormRow label="Speed" description="Fast chats with a smaller model and waits less. Smart thinks more before it answers. Your tasks run on the usual model either way.">
          <Segmented label="Speed" options={SPEEDS} value={talk.speed} disabled={saving} onChange={speed => void change({ talkSpeed: speed }, v => ({ ...v, talk: { ...v.talk, speed } }))} />
        </FormRow>
        <FormRow label={`${view.kageName}'s voice`} description={talk.voice !== 'mac' && !talk.host ? 'Aiden and Ryan need a voice computer. Until you add one below, you hear the Mac voice.' : 'Aiden and Ryan sound more natural and run on your voice computer.'}>
          <Segmented label="Voice" options={VOICES} value={talk.voice} disabled={saving} onChange={voice => void change({ talkVoice: voice }, v => ({ ...v, talk: { ...v.talk, voice } }))} />
        </FormRow>
        <VoiceComputer view={view} change={change} saving={saving} />
      </>}
    </FormGroup>
  );
}
