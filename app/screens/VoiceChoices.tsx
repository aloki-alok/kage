import { useState } from 'react';
import { there } from '../hub-client/computer.ts';
import { TALK_VOICES, type TalkVoice } from '../../src/core/app-contract.ts';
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

const NAMES: Record<TalkVoice, string> = { mac: 'Mac', aiden: 'Aiden', ryan: 'Ryan', eric: 'Eric', dylan: 'Dylan', uncle_fu: 'Uncle Fu', vivian: 'Vivian', serena: 'Serena', sohee: 'Sohee', ono_anna: 'Ono Anna' };
const SOUND: Record<Exclude<TalkVoice, 'mac'>, string> = { aiden: 'Sunny American man', ryan: 'Lively man with rhythm, English', eric: 'Lively man from Chengdu', dylan: 'Young man from Beijing', uncle_fu: 'Seasoned, mellow Chinese man', vivian: 'Bright young Chinese woman', serena: 'Warm, gentle Chinese woman', sohee: 'Warm Korean woman', ono_anna: 'Playful Japanese woman' };
const madeOn = (host: string) => host ? `made on ${host}` : 'needs a voice computer';
const fromOf = (voice: TalkVoice, host: string) => voice === 'mac' ? `Supertonic, a small voice model that runs on ${there('this Mac')}, or Apple's voice when it cannot.` : `${SOUND[voice]}. Qwen3-TTS by Alibaba, ${madeOn(host)}.`;
const voicesOn = (host: string) => TALK_VOICES.map(value => ({ value, label: NAMES[value], from: fromOf(value, host) }));
const LANGUAGES = [
  ['', `Same as ${there('this Mac')}`], ['en_IN', 'English (India)'], ['en_US', 'English (US)'], ['en_GB', 'English (UK)'], ['hi_IN', 'Hindi'], ['es_ES', 'Spanish'], ['fr_FR', 'French'], ['de_DE', 'German'], ['it_IT', 'Italian'], ['pt_BR', 'Portuguese'], ['ja_JP', 'Japanese'], ['ko_KR', 'Korean'], ['zh_CN', 'Chinese'],
].map(([value, label]) => ({ value: value!, label: label! }));

type Choice = { talk: TalkSettings; change: ChangeTalk };

export function VoiceChoice({ talk, change }: Choice) {
  const heard = useSample(), [refused, setRefused] = useState<TalkVoice>();
  const pick = (voice: TalkVoice) => {
    const missing = voice !== 'mac' && !talk.host;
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
