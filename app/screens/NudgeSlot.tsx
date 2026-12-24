import { useEffect } from 'react';
import { PhoneNudge } from '../design/ListRow.tsx';
import { nudgeShape } from '../hub-client/phone-flow.ts';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { writePref } from '../host/prefs.ts';
import { usePref } from '../host/use-prefs.ts';
import { CLAUDE_MISSING } from './ClaudeMissing.tsx';
import type { Claude } from './useClaude.ts';
import { lookOnce, useLatestPhones } from './usePhoneView.ts';

const DISMISSED = 'kage.phoneNudge';

export const chatWaitsOnSetup = (claude: Claude | undefined, sidebar: Sidebar | undefined, row: SideRow | undefined) =>
  Boolean(claude && CLAUDE_MISSING[claude.state]) || [row, ...(sidebar?.chats.flatMap(group => group.rows) ?? [])].some(chat => chat?.mark === 'held');

type Asked = { name: string; onPhoneSection: boolean; waiting: boolean; onSetUp: () => void };

export function usePhoneNudge({ name, onPhoneSection, waiting, onSetUp }: Asked) {
  const view = useLatestPhones(), dismissed = Boolean(usePref(DISMISSED));
  useEffect(lookOnce, []);
  const shape = nudgeShape(view, { dismissed, waitingOnSetup: waiting });
  const card = <PhoneNudge name={name} open={shape === 'card' && !onPhoneSection} onSetUp={onSetUp} onDismiss={() => writePref(DISMISSED, 'off')} />;
  return { nudge: card, onPhone: shape === 'icon' ? onSetUp : undefined };
}
