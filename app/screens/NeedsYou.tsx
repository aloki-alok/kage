import { MAIN_CHAT } from '../../src/core/app-contract.ts';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { ChatEmpty } from '../design/Thread.tsx';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { useWaits } from './useWaits.ts';
import { Waits } from './WaitCards.tsx';

type Props = { side: SideParts; sidebar: Sidebar; asks: readonly SideRow[]; cards: Parameters<typeof useWaits>[0]['cards']; onOpen: (row: SideRow) => void };

export function NeedsYou({ side, sidebar, asks, cards, onOpen }: Props) {
  const row = sidebar.pinned;
  const waits = useWaits({ sidebar, asks, cards, row, chat: MAIN_CHAT, pendingSent: false, onAdvance: onOpen });
  const quiet = !waits.stack.full.length && !waits.stack.done.length && !waits.stack.lost.length;
  return (
    <Shell side={side} title="Needs you">
      {quiet ? <ChatEmpty title="Nothing needs you">Questions and approvals from every chat show up here.</ChatEmpty> : <Waits stack={waits.stack} row={row} onOpen={onOpen} />}
    </Shell>
  );
}
