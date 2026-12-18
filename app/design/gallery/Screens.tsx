import { useState, type ReactNode } from 'react';
import { DotsThree, SidebarSimple } from '@phosphor-icons/react';
import { Frame } from '../Frame.tsx';
import { ChatList, type ListState } from '../ChatList.tsx';
import { OwnerRow, PinnedRow } from '../ListRow.tsx';
import { KageAvatar, OwnerAvatar } from '../Avatar.tsx';
import { Badge } from '../Badge.tsx';
import { IconButton } from '../Button.tsx';
import { ChatEmpty, ChatHead, ChatProblem, Column, ComposerDock, KageTurn, OwnerTurn, TurnSkeleton } from '../Thread.tsx';
import { StepsLine } from '../Steps.tsx';
import { DecisionCard } from '../Decision.tsx';
import { Composer } from '../Composer.tsx';
import { TooltipProvider } from '../Tooltip.tsx';
import { useAttachments } from '../useAttachments.ts';
import { longRun, manyRows, recentRows, runSteps } from './fixtures.ts';
import { toRow } from './kinds.tsx';
import { Attachments } from '../Chat.tsx';
import { chartShot, fakeFile, reportPdf } from './pictures.ts';

export type ScreenName = 'main' | 'thread' | 'loading' | 'empty' | 'failed' | 'many' | 'files';
const none = () => undefined;

function MainChat() {
  const [chosen, setChosen] = useState<string>();
  return (
    <>
      <OwnerTurn>Why did so many calls drop on Tuesday afternoon?</OwnerTurn>
      <KageTurn>
        <StepsLine summary="Read 1 log and searched the code" took="26 s" steps={runSteps} />
        <p>The carrier returned errors from 13:50 to 15:10, and the dialer gives up after one retry, so about 30% of calls in that window dropped instead of waiting.</p>
        <p>Raising the retry budget to 3 fixes it. The change needs the production dialer to restart.</p>
        <DecisionCard question="Restart the production dialer with 3 retries?" why="This can’t be undone: the 41 calls in progress drop when it restarts." answers={[{ label: 'Restart now' }, { label: 'Tonight at 22:00' }, { label: 'Not now' }]} {...(chosen && { chosen })} onAnswer={setChosen} />
      </KageTurn>
    </>
  );
}

function ExportChat() {
  return (
    <>
      <OwnerTurn>The nightly invoice export skipped three customers. Find out why.</OwnerTurn>
      <KageTurn>
        <StepsLine summary="Ran 9 test files" took="1 min 4 s" state="failed" steps={longRun} open />
        <p>The export drops every customer whose region is empty. Three customers signed up through the API last week with no region, so they never reached the file.</p>
      </KageTurn>
    </>
  );
}

function FilesChat() {
  return (
    <>
      <OwnerTurn>Here is what the dialer looked like on Tuesday. Can you write up what happened?</OwnerTurn>
      <Attachments files={[{ name: chartShot.name, picture: chartShot.src, href: chartShot.src, width: chartShot.width, height: chartShot.height, size: chartShot.size }]} />
      <KageTurn>
        <StepsLine summary="Read the chart and 3 log files" took="31 s" steps={runSteps} />
        <p>Answered calls fell by two thirds from 13:50 to 15:10, the same window as the carrier errors. I wrote the incident report with the timeline and the retry fix.</p>
        <Attachments side="start" files={[reportPdf]} />
      </KageTurn>
    </>
  );
}

function ThreadChat() {
  return (
    <>
      <OwnerTurn>Refund for order 88213 came back twice. Can you check what happened and fix it?</OwnerTurn>
      <KageTurn>
        <StepsLine summary="Read the order and 2 refund events" took="9 s" steps={runSteps} />
        <p>Stripe sent the refund webhook twice, 4 seconds apart, and the handler did not check the event id. I refunded nothing new. The customer got 2 emails but 1 refund.</p>
        <p>I opened a pull request that skips an event id it has already seen.</p>
      </KageTurn>
      <OwnerTurn>Thanks. Tell #support it is handled.</OwnerTurn>
      <KageTurn><StepsLine summary="Posted 1 reply in #support" took="2 s" steps={[{ id: 'p1', title: 'Posted in #support', output: 'Refund 88213 was sent once. The second email was a duplicate. Fix in review.' }]} /><p>Done. I replied in the thread.</p></KageTurn>
    </>
  );
}

const SCREENS: Record<ScreenName, { list: ListState; current?: string; title?: string; body: ReactNode; problem?: boolean }> = {
  main: { list: { kind: 'ready', rows: recentRows.map(toRow) }, body: <MainChat /> },
  thread: { list: { kind: 'ready', rows: recentRows.map(toRow) }, current: 'r1', title: 'Refund for order 88213 came back twice', body: <ThreadChat /> },
  loading: { list: { kind: 'loading' }, body: <TurnSkeleton /> },
  empty: { list: { kind: 'ready', rows: [] }, body: <ChatEmpty title="Ask Kage to do something">It works on this Mac, in Slack and on GitHub. Everything it does shows up in the list on the left.</ChatEmpty> },
  failed: { list: { kind: 'failed', problem: 'Could not load your chats. Kage is not answering on this Mac.' }, body: <ChatProblem text="Kage is not answering. Your chats are saved. Trying again in 8 s." onRetry={none} />, problem: true },
  many: { list: { kind: 'ready', rows: manyRows.map(toRow) }, current: 'm3', title: manyRows[3]!.title, body: <ExportChat /> },
  files: { list: { kind: 'ready', rows: recentRows.map(toRow) }, current: 'r3', title: 'Write up the Tuesday dialer incident', body: <FilesChat /> },
};

function useSide() {
  const narrow = matchMedia('(max-width: 719px)').matches;
  const [open, setOpen] = useState(() => !narrow || new URLSearchParams(location.search).get('side') === 'open');
  const lead = open ? undefined : <IconButton label="Show the sidebar" onClick={() => setOpen(true)}><SidebarSimple size={18} /></IconButton>;
  return { open, lead, hide: () => setOpen(false) };
}

export function Screen({ name }: { name: ScreenName }) {
  const screen = SCREENS[name];
  const [draft, setDraft] = useState('');
  const attach = useAttachments(name === 'files' ? { start: { files: [fakeFile('dialer-logs-tuesday.zip', 8_400_000, 'application/zip')], uploads: [0.42] } } : {});
  const side = useSide();
  const decisions = name === 'main' ? <Badge tone="needs">1 decision</Badge> : undefined;
  const pinned = <PinnedRow lead={<KageAvatar size={28} />} name="Kage" note={decisions} current={!screen.current} onSelect={none} />;
  const owner = <OwnerRow avatar={<OwnerAvatar name="Sam Rivera" size={28} />} name="Sam Rivera" note="Kage is on" onSettings={none} />;
  return (
    <TooltipProvider>
      <Frame sideOpen={side.open} onSideClose={side.hide} side={<ChatList pinned={pinned} foot={owner} state={screen.list} current={screen.current} empty="Nothing here yet. Chats, Slack threads and checks show up here as Kage works." onSelect={none} onSearch={none} onNewChat={none} onHide={side.hide} onRetry={none} />}>
        <ChatHead {...(screen.title ? { title: screen.title, onDetails: none } : { title: 'Kage' })} lead={side.lead} tools={<IconButton label="More"><DotsThree size={18} /></IconButton>} />
        <Column busy={name === 'loading'}>{screen.body}</Column>
        <ComposerDock><Composer value={draft} placeholder={screen.title ? 'Reply to Kage' : 'Message Kage'} onChange={setDraft} onSend={none} attach={attach} {...(screen.problem && { offline: 'Kage is not running' })} /></ComposerDock>
      </Frame>
    </TooltipProvider>
  );
}
