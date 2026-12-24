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

const ABOUT: Record<TalkVoice, { label: string; about: string }> = {
  mac: { label: 'Mac', about: 'Built into macOS' },
  aiden: { label: 'Aiden', about: 'Sunny and clear' },
  ryan: { label: 'Ryan', about: 'Lively and quick' },
  eric: { label: 'Eric', about: 'Bright, a bit husky' },
  dylan: { label: 'Dylan', about: 'Young and natural' },
  uncle_fu: { label: 'Uncle Fu', about: 'Low and mellow' },
  vivian: { label: 'Vivian', about: 'Bright, a bit edgy' },
  serena: { label: 'Serena', about: 'Warm and gentle' },
  sohee: { label: 'Sohee', about: 'Warm, expressive' },
  ono_anna: { label: 'Ono Anna', about: 'Playful and light' },
};
const VOICES = TALK_VOICES.map(value => ({ value, ...ABOUT[value] }));
const LANGUAGES = [
  ['', `Same as ${there('this Mac')}`], ['en_IN', 'English (India)'], ['en_US', 'English (US)'], ['en_GB', 'English (UK)'], ['hi_IN', 'Hindi'], ['es_ES', 'Spanish'], ['fr_FR', 'French'], ['de_DE', 'German'], ['it_IT', 'Italian'], ['pt_BR', 'Portuguese'], ['ja_JP', 'Japanese'], ['ko_KR', 'Korean'], ['zh_CN', 'Chinese'],
].map(([value, label]) => ({ value: value!, label: label! }));

type Choice = { talk: TalkSettings; change: ChangeTalk; saving?: boolean | undefined };

export function VoiceChoice({ talk, change, saving }: Choice) {
  const heard = useSample();
  return (
    <>
      <VoicePicker voices={VOICES} value={talk.voice} disabled={saving} heard={heard.trouble ? undefined : heard.voice} playing={heard.playing === true} onHear={v => void playSample(v, () => voiceSample(v))} onChange={voice => change({ talkVoice: voice }, { voice })} />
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
