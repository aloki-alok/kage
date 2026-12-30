import { useState, type ReactNode } from 'react';
import { actions, show } from './navigate.ts';
import { Icon } from '../Icon.tsx';
import { Frame, type Edge } from '../Frame.tsx';
import { readSide, type Side } from '../side-width.ts';
import { ChatList, type ListState } from '../ChatList.tsx';
import { HomeTile, OwnerRow } from '../ListRow.tsx';
import { KageAvatar } from '../Avatar.tsx';
import { IconButton } from '../Button.tsx';
import { ChatEmpty, ChatHead, DrawerOnly, ChatProblem, Column, ComposerDock, KageTurn, OwnerTurn, TurnSkeleton } from '../Thread.tsx';
import { StepsLine } from '../Steps.tsx';
import { DecisionStack } from '../Decision.tsx';
import { Composer } from '../Composer.tsx';
import { TooltipProvider } from '../Tooltip.tsx';
import { useAttachments } from '../useAttachments.ts';
import { longRun, manyRows, recentRows, runSteps } from './fixtures.ts';
import { toRow } from './rows.ts';
import { Attachments, Markdown } from '../Chat.tsx';
import { chartShot, fakeFile, reportPdf } from './pictures.ts';

export type ScreenName = 'main' | 'thread' | 'loading' | 'empty' | 'failed' | 'many' | 'files' | 'jobs';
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
        <DecisionStack decisions={chosen ? [] : [{ id: 'restart', question: 'Restart the production dialer with 3 retries?', from: 'Kage', icon: 'words', accent: 'ember', detail: 'This can’t be undone: the 41 calls in progress drop when it restarts.', answers: [{ label: 'Restart now' }, { label: 'Tonight at 22:00' }, { label: 'Not now' }], onAnswer: setChosen }]} done={chosen ? [{ id: 'restart', text: `You answered “${chosen}”` }] : []} />
      </KageTurn>
    </>
  );
}

function TwoJobsChat() {
  const [chosen, setChosen] = useState<string>();
  const question = 'Roll staging back to yesterday’s build?';
  return (
    <>
      <OwnerTurn>Find out why the refund for order 88213 came back twice, and keep an eye on the staging deploy.</OwnerTurn>
      <KageTurn>
        <p>On both. You don’t need to wait here.</p>
      </KageTurn>
      <KageTurn>
        <StepsLine summary="Read the order and 2 refund events" took="9 s" steps={runSteps} />
        <p>The customer got one refund and two emails. Stripe sent the same event twice. The fix is ready for your review.</p>
      </KageTurn>
      <DecisionStack decisions={chosen ? [] : [{ id: 'roll', question, from: 'Staging deploy', icon: 'words', accent: 'ember', detail: 'Staging has been red since the migration at 11:20. Yesterday’s build passed every check.', answers: [{ label: 'Roll it back' }, { label: 'Leave it' }], onAnswer: setChosen }]} done={chosen ? [{ id: 'roll', text: `You answered “${chosen}”` }] : []} />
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
        <Markdown text={'Stripe sent the refund webhook twice, 4 seconds apart, and the handler did not check the `event.id`. I refunded nothing new:\n\n1. The customer got 2 emails.\n2. The card got 1 refund.\n\nI opened a pull request that skips an event id it has already seen.'} />
      </KageTurn>
      <OwnerTurn>Thanks. Tell #support it is handled.</OwnerTurn>
      <KageTurn><StepsLine summary="Posted 1 reply in #support" took="2 s" steps={[{ id: 'p1', title: 'Posted in #support', output: 'Refund 88213 was sent once. The second email was a duplicate. Fix in review.' }]} /><p>Done. I replied in the thread.</p></KageTurn>
    </>
  );
}

const SCREENS: Record<ScreenName, { list: ListState; current?: string; title?: string; body: ReactNode; problem?: boolean }> = {
  jobs: { list: { kind: 'ready', rows: recentRows.map(toRow) }, body: <TwoJobsChat /> },
  main: { list: { kind: 'ready', rows: recentRows.map(toRow) }, body: <MainChat /> },
  thread: { list: { kind: 'ready', rows: recentRows.map(toRow) }, current: 'r1', title: 'Refund for order 88213 came back twice', body: <ThreadChat /> },
  loading: { list: { kind: 'loading' }, body: <TurnSkeleton /> },
  empty: { list: { kind: 'ready', rows: [] }, body: <ChatEmpty title="Ask Kage to do something">It works on this Mac, in Slack and on GitHub. Everything it does shows up in the list on the left.</ChatEmpty> },
  failed: { list: { kind: 'failed', problem: 'Could not load your chats. Kage is not answering on this Mac.' }, body: <ChatProblem text="Kage is not answering. Your chats are saved. Trying again in 8 s." onRetry={none} />, problem: true },
  many: { list: { kind: 'ready', rows: manyRows.map(toRow) }, current: 'm3', title: manyRows[3]!.title, body: <ExportChat /> },
  files: { list: { kind: 'ready', rows: recentRows.map(toRow) }, current: 'r3', title: 'Write up the Tuesday dialer incident', body: <FilesChat /> },
};

function useSide() {
  const params = new URLSearchParams(location.search);
  const narrow = matchMedia('(max-width: 719px)').matches;
  const [open, setOpen] = useState(() => !narrow || params.get('side') === 'open');
  const [layout, setLayout] = useState<Side>(() => ({ ...readSide(undefined), collapsed: params.get('side') === 'collapsed' }));
  const lead = open ? undefined : <DrawerOnly><IconButton label="Show the sidebar" onClick={() => setOpen(true)}><Icon name="side" size={18} /></IconButton></DrawerOnly>;
  const edge: Edge = { side: layout, label: layout.collapsed ? 'Drag to show the list, or press ⌃⌘S' : 'Drag to resize the list. ⌃⌘S hides it', onChange: next => setLayout(next) };
  return { open, lead, edge, hide: () => setOpen(false) };
}

export function Screen({ name }: { name: ScreenName }) {
  const screen = SCREENS[name];
  const [draft, setDraft] = useState('');
  const attach = useAttachments(name === 'files' ? { start: { files: [fakeFile('dialer-logs-tuesday.zip', 8_400_000, 'application/zip')], uploads: [0.42], sending: true } } : {});
  const side = useSide();
  const home = <HomeTile mark={<KageAvatar size={48} radius={12} />} name="Kage" count={name === 'main' || name === 'jobs' ? 1 : 0} countLabel="1 decision" current={!screen.current} onSelect={() => show('home')} />;
  const owner = <OwnerRow name="Sam Rivera" onSettings={() => show('settings')} onConnectors={actions.onConnectors} />;
  return (
    <TooltipProvider>
      <Frame sideOpen={side.open} onSideClose={side.hide} edge={side.edge} side={<ChatList home={home} foot={owner} state={screen.list} current={screen.current} empty="Nothing here yet. Chats, Slack threads and checks show up here as Kage works." {...actions} onRetry={none} />}>
        <ChatHead {...(screen.title ? { title: screen.title, onDetails: () => show('details-chat') } : { title: 'Kage', icon: 'kage' as const, onDetails: () => show('details-inbox') })} lead={side.lead} tools={<IconButton label="More"><Icon name="dots" size={18} /></IconButton>} />
        <Column busy={name === 'loading'}>{screen.body}</Column>
        <ComposerDock><Composer value={draft} placeholder={screen.title ? 'Reply to Kage' : 'Message Kage'} onChange={setDraft} onSend={() => setDraft('')} onTalk={actions.onTalk} attach={attach} {...(screen.problem && { offline: 'Kage is not running' })} /></ComposerDock>
      </Frame>
    </TooltipProvider>
  );
}
