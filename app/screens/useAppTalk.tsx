import { MAIN_CHAT } from '../../src/core/app-contract.ts';
import { usePhone } from '../design/phone.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { chatKeyOf, type SideRow } from '../hub-client/sidebar.ts';
import { TalkOptions } from './TalkOptions.tsx';
import { useTalkDock } from './TalkDock.tsx';
import type { AppData } from './useAppData.ts';
import { rowWithKey } from './useChatSessions.ts';

type Here = { visible: SideRow | undefined; showWelcome: boolean; open: (row: SideRow) => void; openVoice: () => void };

export function useAppTalk({ talk, settings, sidebar }: AppData, { visible, showWelcome, open, openVoice }: Here) {
  const phone = usePhone();
  const { docked, floating } = useTalkDock(talk, {
    phone,
    mark: phone ? settings.view.kageName : undefined,
    options: <TalkOptions settings={settings} onAll={openVoice} />,
    name: phone ? shownName(settings.view.kageName, true) : sidebar?.pinned.title ?? settings.view.kageName,
    chat: visible && sidebar ? chatKeyOf(visible, sidebar.known) : undefined,
    archived: (sidebar?.archived ?? []).map(r => chatKeyOf(r, sidebar?.known ?? [])),
    mustEnd: showWelcome || (settings.loaded && !settings.loadFailed && !settings.view.talk.on),
    onBack: key => { const to = sidebar && rowWithKey(sidebar, key); if (to) open(to); },
  });
  const canStart = settings.view.talk.on && !talk.view;
  return { talkBar: docked, floating, onTalk: canStart ? talk.start : undefined, onHomeTalk: canStart ? () => talk.start(MAIN_CHAT, 'the main chat') : undefined };
}
