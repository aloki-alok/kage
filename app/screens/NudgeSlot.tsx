import { useEffect } from 'react';
import { PhoneNudge } from '../design/ListRow.tsx';
import { nudgeShows } from '../hub-client/phone-flow.ts';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { writePref } from '../host/prefs.ts';
import { usePref } from '../host/use-prefs.ts';
import { CLAUDE_MISSING } from './ClaudeMissing.tsx';
import type { Claude } from './useClaude.ts';
import { lookOnce, useLatestPhones } from './usePhoneView.ts';

const DISMISSED = 'kage.phoneNudge';

export const chatWaitsOnSetup = (claude: Claude | undefined, sidebar: Sidebar | undefined, row: SideRow | undefined) =>
  Boolean(claude && CLAUDE_MISSING[claude.state]) || [row, ...(sidebar?.chats.flatMap(group => group.rows) ?? [])].some(chat => chat?.mark === 'held');

export function NudgeSlot({ name, hidden, onSetUp }: { name: string; hidden: boolean; onSetUp: () => void }) {
  const view = useLatestPhones(), dismissed = Boolean(usePref(DISMISSED));
  useEffect(lookOnce, []);
  return <PhoneNudge name={name} open={nudgeShows(view, { dismissed, waitingOnSetup: hidden })} onSetUp={onSetUp} onDismiss={() => writePref(DISMISSED, 'off')} />;
}
