import { Button } from '../design/Button.tsx';
import { ClosesPopover } from '../design/Popover.tsx';
import { OptionLine, OptionList } from '../design/OptionList.tsx';
import type { SettingsState } from './useSettings.ts';
import { PaceChoice, VoiceChoice, talkChanger } from './VoiceChoices.tsx';

export function TalkOptions({ settings: { view: { talk }, change }, onAll }: { settings: Pick<SettingsState, 'view' | 'change'>; onAll: () => void }) {
  return (
    <OptionList>
      <OptionLine label="Speed"><PaceChoice /></OptionLine>
      <VoiceChoice talk={talk} change={talkChanger(change)} />
      <ClosesPopover><Button size="small" onClick={onAll}>All voice settings</Button></ClosesPopover>
    </OptionList>
  );
}
