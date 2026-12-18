import { useState } from 'react';
import { ChatList, type ListState } from '../ChatList.tsx';
import { PinnedRow } from '../ListRow.tsx';
import { KageAvatar } from '../Avatar.tsx';
import { Badge } from '../Badge.tsx';
import { StepsLine } from '../Steps.tsx';
import { DecisionCard } from '../Decision.tsx';
import { Composer } from '../Composer.tsx';
import { useAttachments } from '../useAttachments.ts';
import { ChatProblem, KageTurn, TurnSkeleton } from '../Thread.tsx';
import { longRun, manyRows, recentRows, runSteps } from './fixtures.ts';
import { toRow } from './kinds.tsx';
import { Block } from './Block.tsx';
import styles from './components.module.css';

const none = () => undefined;
const pinned = <PinnedRow lead={<KageAvatar size={36} />} name="Kage" note={<Badge tone="needs">1 decision</Badge>} onSelect={none} />;
const LISTS: { title: string; state: ListState }[] = [
  { title: 'Ready, a 60-character title', state: { kind: 'ready', rows: recentRows.map(toRow) } },
  { title: '200 rows', state: { kind: 'ready', rows: manyRows.map(toRow) } },
  { title: 'Loading', state: { kind: 'loading' } },
  { title: 'Empty', state: { kind: 'ready', rows: [] } },
  { title: 'Failed', state: { kind: 'failed', problem: 'Could not load your chats. Kage is not answering on this Mac.' } },
];

function Lists() {
  return (
    <Block title="Sidebar list: ready, 200 rows, loading, empty, failed" wide>
      <div className={styles.grid3}>
        {LISTS.map(list => (
          <div key={list.title} className={styles.side} aria-label={list.title}>
            <ChatList pinned={pinned} state={list.state} current="r3" empty="Nothing here yet. Chats, Slack threads and checks show up here as Kage works." onSelect={none} onSearch={none} onNewChat={none} onRetry={none} />
          </div>
        ))}
      </div>
    </Block>
  );
}

function StepsBlock() {
  return (
    <Block title="Steps: closed, open, running, failed, 9 steps">
      <div className={styles.well}>
        <StepsLine summary="Read 1 log and searched the code" took="26 s" steps={runSteps} />
        <StepsLine summary="Read 1 log and searched the code" took="26 s" steps={runSteps} open />
        <StepsLine summary="Reading the carrier status page" state="live" steps={runSteps.slice(0, 2)} />
        <StepsLine summary="Ran 9 test files" took="1 min 4 s" state="failed" steps={longRun} open />
      </div>
    </Block>
  );
}

function Decisions() {
  const [busy, setBusy] = useState<string>();
  const card = { question: 'Roll back the carrier change on the production dialer?', why: 'This can’t be undone: the 41 calls in progress drop when the dialer restarts.', answers: [{ label: 'Roll back' }, { label: 'Not now' }] };
  return (
    <Block title="Decision: ready, sending, chosen, failed">
      <div className={styles.well}>
        <KageTurn><p>Calls dropped because the retry budget is 1 and the carrier returned 503s from 13:50.</p><DecisionCard {...card} busy={busy} onAnswer={setBusy} /></KageTurn>
        <DecisionCard {...card} busy="Roll back" onAnswer={none} />
        <DecisionCard {...card} chosen="Not now" onAnswer={none} />
        <DecisionCard {...card} problem="Kage did not get your answer. Try again." onAnswer={none} />
      </div>
    </Block>
  );
}

function Composers() {
  const [text, setText] = useState('');
  const attach = useAttachments();
  return (
    <Block title="Composer, chat loading and failed" wide>
      <div className={styles.grid3}>
        <Composer value={text} placeholder="Message Kage" onChange={setText} onSend={none} attach={attach} />
        <Composer value="Roll it back after 18:00 when calls are quiet" placeholder="Message Kage" onChange={none} onSend={none} attach={attach} />
        <Composer value="" placeholder="Message Kage" onChange={none} onSend={none} offline="Kage is not running" />
      </div>
      <div className={styles.grid3}>
        <TurnSkeleton />
        <ChatProblem text="Could not load this chat. Kage is not answering. Trying again in 8 s." onRetry={none} />
      </div>
    </Block>
  );
}

export function ChatParts() {
  return (
    <>
      <Lists />
      <StepsBlock />
      <Decisions />
      <Composers />
    </>
  );
}
