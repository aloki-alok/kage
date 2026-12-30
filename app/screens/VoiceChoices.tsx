import { useState } from 'react';
import { there } from '../hub-client/computer.ts';
import { isMacVoice, TALK_VOICES, type TalkVoice } from '../../src/core/app-contract.ts';
import { PaceSlider } from '../design/PaceSlider.tsx';
import { Select } from '../design/Select.tsx';
import { VoicePicker } from '../design/VoicePicker.tsx';
import { PACES, setPace } from '../host/pace.ts';
import { usePace } from '../host/use-prefs.ts';
import { playSample, useSample } from '../host/sample.ts';
import type { SettingsPatch, SettingsView } from '../hub-client/settings.ts';
import { voiceSample } from '../hub-client/talk.ts';
import type { SettingsState } from './useSettings.ts';

export type TalkSettings = SettingsView['talk'];
export type ChangeTalk = (patch: SettingsPatch, next: Partial<TalkSettings>) => void;
export const talkChanger = (change: SettingsState['change']): ChangeTalk => (patch, next) => void change(patch, v => ({ ...v, talk: { ...v.talk, ...next } }));

const NAMES: Record<TalkVoice, string> = { aiden: 'Aiden', serena: 'Serena', 'mac-3': 'Mac 3', 'mac-4': 'Mac 4', 'mac-5': 'Mac 5', 'mac-6': 'Mac 6', 'mac-7': 'Mac 7', mac: 'Mac 8', 'mac-9': 'Mac 9', 'mac-10': 'Mac 10' };
const SOUND: Record<TalkVoice, string> = { aiden: 'Sunny American man', serena: 'Warm, gentle Chinese woman', 'mac-3': 'High, unhurried voice', 'mac-4': 'High, quick voice', 'mac-5': 'Mellow, higher voice', 'mac-6': 'Middle voice', 'mac-7': 'Deep voice', mac: 'Deep, quick voice', 'mac-9': 'Middle, lower voice', 'mac-10': 'Deepest voice' };
const madeOn = (host: string) => host ? `made on ${host}` : 'needs a voice computer';
const fromOf = (voice: TalkVoice, host: string) => isMacVoice(voice) ? `${SOUND[voice]}. Supertonic, a small voice model that runs on ${there('this Mac')}, or Apple's voice when it cannot.` : `${SOUND[voice]}. Qwen3-TTS by Alibaba, ${madeOn(host)}.`;
const voicesOn = (host: string) => TALK_VOICES.map(value => ({ value, label: NAMES[value], from: fromOf(value, host) }));
const LANGUAGES = [
  ['', `Same as ${there('this Mac')}`], ['en_IN', 'English (India)'], ['en_US', 'English (US)'], ['en_GB', 'English (UK)'], ['hi_IN', 'Hindi'], ['es_ES', 'Spanish'], ['fr_FR', 'French'], ['de_DE', 'German'], ['it_IT', 'Italian'], ['pt_BR', 'Portuguese'], ['ja_JP', 'Japanese'], ['ko_KR', 'Korean'], ['zh_CN', 'Chinese'],
].map(([value, label]) => ({ value: value!, label: label! }));

type Choice = { talk: TalkSettings; change: ChangeTalk };

export function VoiceChoice({ talk, change }: Choice) {
  const heard = useSample(), [refused, setRefused] = useState<TalkVoice>();
  const pick = (voice: TalkVoice) => {
    const missing = !isMacVoice(voice) && !talk.host;
    setRefused(missing ? voice : undefined);
    if (!missing) change({ talkVoice: voice }, { voice });
  };
  return (
    <>
      <VoicePicker voices={voicesOn(talk.host)} value={talk.voice} heard={heard.trouble ? undefined : heard.voice} playing={heard.playing === true} onHear={v => void playSample(v, () => voiceSample(v))} onChange={pick} />
      {refused && !talk.host && <span role="alert">{NAMES[refused]} needs a voice computer. Add one on your computer, in Settings, Voice.</span>}
      {heard.trouble && <span role="alert">{heard.trouble}</span>}
    </>
  );
}

export function LanguageChoice({ talk, change }: Choice) {
  const known = LANGUAGES.some(l => l.value === talk.language) ? LANGUAGES : [...LANGUAGES, { value: talk.language, label: talk.language }];
  return <Select label="Language" options={known} value={talk.language} onChange={language => change({ talkLanguage: language }, { language })} />;
}

export function PaceChoice() {
  const pace = usePace();
  return <PaceSlider label="Speaking speed" value={pace} {...PACES} onChange={setPace} />;
}
