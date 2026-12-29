import { createRoot } from 'react-dom/client';
import type { ReactNode } from 'react';
import '../../design/tokens.css';
import { TooltipProvider } from '../../design/Tooltip.tsx';
import { connectorList } from './fixtures.ts';
import { ConnectorsPage, DownPage, StoppedPage, DetailsPage, SettingsPage } from './FormPages.tsx';
import { Screen } from '../../design/gallery/Screens.tsx';
import { AsksPage } from './AsksPage.tsx';
import { HomePage } from './HomePage.tsx';
import { TalkPage } from './TalkPage.tsx';
import { PHONE_PAGES } from './PhonePages.tsx';
import { FirstRunPage, NewChatPage, PalettePage, WhatsappPage } from './OverlayPages.tsx';

const PAGES: Record<string, () => ReactNode> = {
  home: () => <HomePage />,
  asks: () => <AsksPage />,
  chat: () => <Screen name="jobs" />,
  main: () => <Screen name="main" />,
  thread: () => <Screen name="thread" />,
  empty: () => <Screen name="empty" />,
  loading: () => <Screen name="loading" />,
  many: () => <Screen name="many" />,
  failed: () => <Screen name="failed" />,
  files: () => <Screen name="files" />,
  call: () => <TalkPage at="home" />,
  search: () => <PalettePage />,
  settings: () => <SettingsPage kind="full" />,
  'settings-empty': () => <SettingsPage kind="empty" />,
  'settings-failed': () => <SettingsPage kind="failed" />,
  connectors: () => <ConnectorsPage list={connectorList} />,
  'connectors-empty': () => <ConnectorsPage list={[]} />,
  'connectors-failed': () => <ConnectorsPage list="failed" />,
  'firstrun-name': () => <FirstRunPage name="name" />,
  'firstrun-trust': () => <FirstRunPage name="trust" />,
  'firstrun-claude': () => <FirstRunPage name="claude" />,
  'firstrun-notify': () => <FirstRunPage name="notify" />,
  'firstrun-reach': () => <FirstRunPage name="reach" />,
  'firstrun-task': () => <FirstRunPage name="task" />,
  newchat: () => <NewChatPage />,
  whatsapp: () => <WhatsappPage />,
  'whatsapp-failed': () => <WhatsappPage failed />,
  'details-chat': () => <DetailsPage kind="chat" />,
  'details-job': () => <DetailsPage kind="job" />,
  'details-kagelet': () => <DetailsPage kind="kagelet" />,
  'details-inbox': () => <DetailsPage kind="inbox" />,
  palette: () => <PalettePage />,
  down: () => <DownPage />,
  stopped: () => <StoppedPage />,
  talk: () => <TalkPage at="home" />,
  'talk-away': () => <TalkPage at="away" />,
  'talk-settings': () => <TalkPage at="settings" />,
  ...PHONE_PAGES,
};

const params = new URLSearchParams(location.search);
const theme = params.get('theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
const page = PAGES[params.get('screen') ?? ''];
const list = <ul>{Object.keys(PAGES).map(name => <li key={name}><a href={`?screen=${name}`}>{name}</a></li>)}</ul>;
const root = document.getElementById('root');
if (root) createRoot(root).render(<TooltipProvider>{page ? page() : list}</TooltipProvider>);
