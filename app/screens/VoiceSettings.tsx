import { useState } from 'react';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { Segmented } from '../design/Segmented.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextField } from '../design/TextField.tsx';
import type { SettingsView } from '../hub-client/settings.ts';
import type { SettingsState } from './useSettings.ts';

const VOICES = [{ value: 'mac', label: 'Mac' }, { value: 'aiden', label: 'Aiden' }, { value: 'ryan', label: 'Ryan' }] as const;

export function VoiceGroup({ view, change, saving }: { view: SettingsView; change: SettingsState['change']; saving?: boolean }) {
  const { talk } = view;
  const [host, setHost] = useState(talk.host);
  const saveHost = () => { const next = host.trim(); if (next !== talk.host) void change({ talkHost: next }, v => ({ ...v, talk: { ...v.talk, host: next } })); };
  const needsHost = talk.voice !== 'mac' && !talk.host;
  return (
    <FormGroup title="Voice" note="Changes apply the next time you start talking.">
      <FormRow label="Talk out loud" description={`Shows a microphone in the message box. Your speech is turned into text on this Mac, and ${view.kageName} answers through Claude.`}>
        <Switch label="Talk out loud" checked={talk.on} disabled={saving} onChange={on => void change({ talkOn: on }, v => ({ ...v, talk: { ...v.talk, on } }))} />
      </FormRow>
      {talk.on && <FormRow label={`${view.kageName}'s voice`} description={needsHost ? 'Aiden and Ryan need a voice computer. Until you add one below, you hear the Mac voice.' : 'Aiden and Ryan sound more natural and run on your voice computer.'}>
        <Segmented label="Voice" options={VOICES} value={talk.voice} disabled={saving} onChange={voice => void change({ talkVoice: voice }, v => ({ ...v, talk: { ...v.talk, voice } }))} />
      </FormRow>}
      {talk.on && talk.voice !== 'mac' && <FormRow label="Voice computer" description="The ssh name of a computer with an NVIDIA graphics card, set up for the voice.">
        <TextField disabled={saving} label="Voice computer" placeholder="my-pc" value={host} maxLength={100} onChange={e => setHost(e.target.value)} onBlur={saveHost} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>}
    </FormGroup>
  );
}
