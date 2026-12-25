import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { writePref } from '../host/prefs.ts';
import { LinkNotice } from '../design/LinkNotice.tsx';
import { PageStack, RootPage, type StackPage } from '../design/PageStack.tsx';
import { TabBar } from '../design/TabBar.tsx';
import { KeptScroll } from '../design/kept-scroll.ts';
import { SheetBack } from '../design/sheet-back.ts';
import { Toasts } from '../design/Overlays.tsx';
import { nextWait, rowId, waitRow } from '../hub-client/sidebar.ts';
import { NewChat } from './NewChat.tsx';
import { Palette } from './Palette.tsx';
import type { Page, Tab } from './phone-route.ts';
import { phoneTabs } from './phone-tabs.ts';
import { PhonePage, PhoneRoot, type PhoneHere } from './PhonePages.tsx';
import type { Section } from './settings-sections.ts';
import { useAlerts } from './useAlerts.ts';
import type { AppData } from './useAppData.ts';
import { useAppTalk } from './useAppTalk.tsx';
import { useChatOpener } from './useChatSessions.ts';
import { usePresence } from './useAway.ts';
import { useOrders } from './useOrders.ts';
import { useSlow } from './useSlow.ts';
import { usePhoneChats } from './usePhoneChats.ts';
import { usePhoneRoute } from './usePhoneRoute.ts';
import { startedChat } from './useWelcome.ts';
import styles from './App.module.css';

const BLIP_MS = 1200;

const pageKey = (page: Page) => (page.at === 'chat' ? page.id : page.at === 'settings' ? `settings:${page.section}` : page.at);

export function PhoneApp({ data }: { data: AppData }) {
  const { settings, sidebar, complete, inbox: { cards, notes }, waits, runner, manage, orders } = data;
  const { routes, spot, move } = usePhoneRoute();
  const chats = usePhoneChats(routes, spot.stack, sidebar, complete);
  const [places] = useState(() => new Map<string, { top: number; atEnd: boolean }>());
  const [sheet, setSheet] = useState<'new' | 'search'>();
  usePresence();
  const showSheet = (next: 'new' | 'search') => {
    flushSync(() => setSheet(next));
    document.querySelector<HTMLElement>('[role=dialog] :is(textarea, input)')?.focus();
  };
  const lost = useSlow(Boolean(data.link && sidebar), BLIP_MS) ? data.link : undefined;
  const top = spot.stack.at(-1);
  const visible = top ? (top.at === 'chat' ? chats.rowFor(top.id) : undefined) : spot.tab === 'kage' ? sidebar?.pinned : undefined;
  const openTab = (tab: Tab) => { if (top) return; routes.tab(tab); };
  const openSection = (section: Section) => routes.push({ at: 'settings', section });
  const openSettings = (section?: Section) => { routes.tab('settings'); if (section) openSection(section); };
  const openConnectors = () => { routes.tab('settings'); routes.push({ at: 'connectors' }); };
  const { talkBar, floating, onTalk } = useAppTalk(data, { visible, showWelcome: false, open: chats.open, openVoice: () => openSettings('voice') });
  useAlerts(sidebar, complete, cards, notes, waits.length, settings.loaded && !settings.loadFailed && settings.view.notifications, runner, visible?.key ?? '');
  useChatOpener(sidebar, waits, chats.open);
  useOrders(orders, { openPage: page => (page === 'connectors' ? openConnectors() : openSettings(page)), showList: () => routes.tab('chats') });
  const here: PhoneHere = { data, chats, onSettingsSection: openSection, onConnectors: openConnectors, onBack: routes.back, onNew: () => showSheet('new'), onSearch: () => showSheet('search'), talkBar, onTalk };
  const bar = <TabBar tabs={phoneTabs(waits.length, data.name)} current={spot.tab} onSelect={openTab} />;
  const memory = useMemo(() => new Map<string, { key: string; places: typeof places }>(), [places]);
  const scoped = (key: string) => memory.get(key) ?? memory.set(key, { key, places }).get(key)!;
  const pages: StackPage[] = [
    { key: 'tabs', node: <RootPage bar={bar}><KeptScroll key={spot.tab} value={scoped(`tab:${spot.tab}`)}><PhoneRoot tab={spot.tab} {...here} /></KeptScroll></RootPage> },
    ...spot.stack.map(page => ({ key: pageKey(page), node: <KeptScroll value={scoped(pageKey(page))}><PhonePage page={page} {...here} /></KeptScroll> })),
  ];
  return (
    <SheetBack.Provider value={routes.sheet}>
      <PageStack pages={pages} how={move} noticed={Boolean(lost)} />
      <LinkNotice title={lost?.title} line={lost?.brief} />
      {floating}
      {!top && (spot.tab === 'chats' || spot.tab === 'needs') && data.talk.why && <div className={styles.callWhy} data-call-why role="alert">{data.talk.why}</div>}
      <NewChat show={sheet === 'new'} close={() => setSheet(undefined)} started={(key, held) => { setSheet(undefined); chats.open(startedChat(key, held)); }} />
      {sidebar && <Palette open={sheet === 'search'} onClose={() => setSheet(undefined)} sidebar={sidebar} waits={waits} current={visible} onOpen={chats.open} onNextWaiting={() => { const next = waitRow(nextWait(waits, visible ? rowId(visible) : undefined)); if (next) chats.open(next); }} onNewChat={() => showSheet('new')} onConnectors={openConnectors} onSettings={() => openSettings()} onMarkUnread={row => writePref(`kage.seen.${row.key}`, '0')} />}
      <Toasts items={manage.toasts} onDismiss={manage.dismiss} />
    </SheetBack.Provider>
  );
}
