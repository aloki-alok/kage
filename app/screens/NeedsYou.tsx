import { Shell, type SideParts } from '../design/Shell.tsx';
import { Skeleton } from '../design/Feedback.tsx';
import { ChatEmpty } from '../design/Thread.tsx';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { hasCards } from './chat-quiet.ts';
import { useWaits } from './useWaits.ts';
import { Handled } from './Handled.tsx';
import { Waits } from './WaitCards.tsx';

type Props = { known: boolean; side: SideParts; sidebar: Sidebar; asks: readonly SideRow[]; cards: Parameters<typeof useWaits>[0]['cards']; onOpen: (row: SideRow) => void };

const NEEDS_LIST = 'needs';

export function NeedsYou({ known, side, sidebar, asks, cards, onOpen }: Props) {
  const row = sidebar.pinned;
  const waits = useWaits({ sidebar, asks, cards, row, chat: NEEDS_LIST, list: NEEDS_LIST, pendingSent: false, onAdvance: onOpen });
  const quiet = !hasCards(waits.stack);
  return (
    <Shell side={side} title="Needs you">
      <Waits stack={waits.stack} row={row} onOpen={onOpen} />
      {quiet && !known && <Skeleton lines={[55, 95, 95, 0, 60, 95, 95]} />}
      {quiet && known && <ChatEmpty title="Nothing needs you">Questions and approvals from every chat show up here.</ChatEmpty>}
      <Handled rows={sidebar.handled} />
    </Shell>
  );
}
