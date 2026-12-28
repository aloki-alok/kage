import type { ReactNode } from 'react';
import { Shell } from '../design/Shell.tsx';
import { chatNotice } from '../hub-client/list-trouble.ts';
import { NO_CHATS } from '../hub-client/words.ts';
import { rowId, type SideRow } from '../hub-client/sidebar.ts';
import { DownState } from '../design/DownState.tsx';
import { Skeleton } from '../design/Feedback.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import { ConnectorsPage } from './Connectors.tsx';
import { NeedsYou } from './NeedsYou.tsx';
import type { Page, Tab } from './phone-route.ts';
import type { Section } from './settings-sections.ts';
import { SettingsList, SettingsPage } from './PhoneSettings.tsx';
import { ChatListPage } from './SidebarNav.tsx';
import type { AppData } from './useAppData.ts';
import type { usePhoneChats } from './usePhoneChats.ts';

export type PhoneHere = {
  data: AppData; chats: ReturnType<typeof usePhoneChats>; onSettingsSection: (section: Section) => void;
  onConnectors: () => void; onBack: () => void; onNew: () => void; onSearch: () => void; talkBar: ReactNode; onTalk: ((key: string, title: string) => void) | undefined;
};

const PHONE_SIDE = { phone: {} };

function Starting({ data, back }: { data: AppData; back?: () => void }) {
  return <Shell side={{ phone: back ? { back } : {} }}>{data.link ? <DownState title={data.link.title} line={data.link.line} checking={data.checking} onRetry={data.retry} /> : <Skeleton lines={[55, 0, 95, 88, 92, 60]} />}</Shell>;
}

function PhoneChat({ row, back, advance, data, chats, onConnectors, talkBar, onTalk }: PhoneHere & { row: SideRow | undefined; back?: () => void; advance: (row: SideRow) => void }) {
  const { sidebar, manage, asks, cards, runner, link } = data;
  if (!row || !sidebar) return <Starting data={data} {...(back && { back })} />;
  return <ChatScreen name={data.name} mark={data.mark} onStarted={data.retry} side={{ phone: back ? { back } : {} }} manage={manage} row={row} sidebar={sidebar} asks={asks} cards={cards} notes={data.inbox.notes ?? []} names={data.inbox.names} onOpen={chats.open} onAdvance={advance} onConnectors={onConnectors} runnerFix={runner.state === 'failing' ? runner.fix : undefined} hubOffline={link?.title} notice={chatNotice({ health: data.health, trouble: data.lasting, now: Date.now(), name: data.name })} talkBar={talkBar} onTalk={onTalk} onLeft={back} />;
}

export function PhoneRoot(props: PhoneHere & { tab: Tab }) {
  const { tab, data, chats } = props;
  const { sidebar, complete, waits, settings } = data;
  if (tab === 'kage') return <PhoneChat {...props} row={sidebar?.pinned} advance={chats.open} />;
  if (!sidebar) return <Starting data={data} />;
  if (tab === 'needs') return <NeedsYou side={PHONE_SIDE} known={complete && data.inbox.cards !== undefined} sidebar={sidebar} asks={data.asks} cards={data.cards} onOpen={chats.open} />;
  if (tab === 'settings') return <SettingsList side={PHONE_SIDE} talkBar={props.talkBar} settings={settings} runner={data.runner} onOpen={props.onSettingsSection} />;
  return <ChatListPage leaving={data.manage.leaving} name={data.name} sidebar={sidebar} decisions={waits.length} complete={complete} problem={data.link?.line ?? (data.lasting && NO_CHATS)} heardChats={data.heardChats} onRetry={data.retry} retrying={data.checking} onNew={props.onNew} onSearch={props.onSearch} onSelect={chats.open} />;
}

export function PhonePage({ page, ...here }: PhoneHere & { page: Page }) {
  if (page.at === 'settings') {
    const { data } = here;
    if (!data.sidebar) return <Starting data={data} back={here.onBack} />;
    if (page.section === 'connectors') return <ConnectorsPage side={{ phone: { back: here.onBack } }} talkBar={here.talkBar} settings={data.settings} />;
    return <SettingsPage section={page.section} side={{ phone: { back: here.onBack } }} talkBar={here.talkBar} settings={data.settings} runner={data.runner} checking={data.checking} onCheck={data.check} />;
  }
  const row = here.chats.rowFor(page.id);
  return <PhoneChat key={row ? rowId(row) : page.id} {...here} row={row} back={here.onBack} advance={here.chats.swap} />;
}
