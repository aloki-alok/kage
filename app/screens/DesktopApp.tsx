import { useState } from 'react';
import { writePref } from '../host/prefs.ts';
import { Shell } from '../design/Shell.tsx';
import { Toasts } from '../design/Overlays.tsx';
import { nextWait, rowId, waitRow } from '../hub-client/sidebar.ts';
import { chatNotice } from '../hub-client/list-trouble.ts';
import { APP_GONE, CHATS_WAIT, NO_CHATS, SIGNED_OUT } from '../hub-client/words.ts';
import { Body } from './AppBody.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import { FirstRun } from './FirstRun.tsx';
import { NewChat } from './NewChat.tsx';
import { chatWaitsOnSetup, usePhoneNudge } from './NudgeSlot.tsx';
import { Palette } from './Palette.tsx';
import { Settings } from './Settings.tsx';
import { sideParts } from './SidebarNav.tsx';
import { useAlerts } from './useAlerts.ts';
import { EMPTY, type AppData } from './useAppData.ts';
import { useAppTalk } from './useAppTalk.tsx';
import { useChatOpener, useChatSessions } from './useChatSessions.ts';
import { usePresence } from './useAway.ts';
import { useOrders } from './useOrders.ts';
import { useClaude } from './useClaude.ts';
import { useFollowRoute, useRoute } from './useRoute.ts';
import { useKeyboardNav, useSettingsShortcut } from './useShortcuts.ts';
import { useSideLayout } from './useSideLayout.ts';
import { startedChat, useWelcome, type Opening } from './useWelcome.ts';

export function DesktopApp({ data }: { data: AppData }) {
  const { settings, health, ready, sidebar, name, mark, orders, complete, inbox: { cards: inboxCards, notes, names }, cards, asks, waits, runner, manage, retry } = data;
  const route = useRoute(), { view, section, openSettings } = route, openConnectors = () => openSettings('connectors');
  const layout = useSideLayout(view);
  const [paletteOpen, setPaletteOpen] = useState(false);
  usePresence();
  const { row, setOpenRow } = useChatSessions(sidebar, complete);
  const open = (next: Opening) => { layout.closeDrawer(); setOpenRow(next); writePref('kage.open', rowId(next)); route.go({ at: 'chat', id: rowId(next) }); };
  const { welcome, setWelcome, showWelcome, closeWelcome } = useWelcome(settings, open);
  const newChat = () => { if (showWelcome || !ready) return; layout.closeDrawer(); route.go({ at: 'new' }); };
  useFollowRoute(route, { row, complete, setOpenRow, onBack: () => { layout.closeDrawer(); setPaletteOpen(false); setWelcome(was => was && 'closed'); } });
  useAlerts(sidebar, complete, inboxCards, notes, waits.length, settings.loaded && !settings.loadFailed && settings.view.notifications, runner, view === 'row' && !showWelcome && !route.creating ? row?.key ?? '' : '');
  useKeyboardNav(waits, row, open, () => setPaletteOpen(true), newChat);
  useChatOpener(sidebar, waits, target => { setWelcome('closed'); open(target); });
  useSettingsShortcut(() => openSettings());
  useOrders(orders, { openPage: openSettings, showList: layout.show });
  const { talkBar, floating, onTalk } = useAppTalk(data, { visible: view === 'row' ? row : undefined, showWelcome, open, openVoice: () => openSettings('voice') });
  const ownToken = settings.view.options.some(o => o.key === 'claudeToken' && o.saved), claude = useClaude({ on: ready && !showWelcome, ownToken, callTrouble: data.talk.why });
  const claudeMissing = runner.state === 'ready' && !data.talk.why ? undefined : claude;
  const runnerFix = runner.state === 'failing' && !(runner.cause === 'signed-out' && claude.justSignedIn) ? runner.fix : undefined;
  const onPhoneSection = view === 'settings' && section === 'phone', waitingOnSetup = chatWaitsOnSetup(claudeMissing, sidebar, row);
  const phoneNudge = usePhoneNudge({ name, onPhoneSection, waiting: waitingOnSetup, onSetUp: () => openSettings('phone') });
  const hubOffline = health?.kind === 'signed-out' ? SIGNED_OUT : health?.kind === 'closed' ? APP_GONE : undefined;
  const listProblem = health && !ready ? CHATS_WAIT : data.lasting && (sidebar ? NO_CHATS : CHATS_WAIT);
  const side = sideParts({
    problem: listProblem, heardChats: data.heardChats, onRetry: sidebar && retry, retrying: data.checking,
    ...phoneNudge, leaving: manage.leaving, menuFor: manage.menuFor,
    sidebar: sidebar ?? EMPTY, decisions: waits.length, complete: Boolean(sidebar) && complete, onNew: newChat, onConnectors: openConnectors, connectedPage: view === 'settings' && section === 'connectors', onSearch: () => setPaletteOpen(true),
    awayLabel: settings.view.away.on ? 'Away' : undefined, selected: view !== 'row' || !row ? undefined : rowId(row), onSelect: open,
    ownerName: settings.view.ownerName, name, mark, onSettings: () => openSettings(), hidden: layout.hidden, onShow: () => layout.setHidden(false), onHide: () => layout.setHidden(true), edge: layout.edge,
  });
  const screen = () => {
    if (showWelcome) return <FirstRun settings={settings} ownToken={ownToken} preview={welcome === 'preview'} review={welcome === 'review'} onDone={closeWelcome} />;
    if (ready && view === 'settings') return <Settings section={section} onSection={openSettings} side={side} talkBar={talkBar} settings={settings} runner={runner} checking={data.checking} onCheck={data.check} onWelcome={setWelcome} />;
    if (row && sidebar && view !== 'settings') return <ChatScreen list={layout} name={name} mark={mark} claude={claudeMissing} onStarted={retry} side={side} manage={manage} row={row} sidebar={sidebar} asks={asks} cards={cards} notes={notes ?? []} names={names} onOpen={open} onConnectors={openConnectors} runnerFix={runnerFix} hubOffline={hubOffline} notice={chatNotice({ health, trouble: data.lasting, now: Date.now(), name })} talkBar={talkBar} onTalk={onTalk} onLeft={() => open(sidebar.pinned)} />;
    return <Shell side={side} composer={talkBar}><Body health={health} trouble={data.trouble} checking={data.checking} onRetry={retry} /></Shell>;
  };
  return <>{screen()}{floating}<NewChat show={route.creating} close={route.leave} started={(key, held) => open(startedChat(key, held))} />{sidebar && <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} sidebar={sidebar} waits={waits} current={row} onOpen={open} onNextWaiting={() => { const t = waitRow(nextWait(waits, row ? rowId(row) : undefined)); if (t) open(t); }} onNewChat={newChat} onConnectors={openConnectors} onSettings={() => openSettings()} onMarkUnread={r => writePref(`kage.seen.${r.key}`, '0')} />}<Toasts items={manage.toasts} onDismiss={manage.dismiss} /></>;
}
