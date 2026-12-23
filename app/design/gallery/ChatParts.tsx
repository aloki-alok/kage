import { useState } from 'react';
import { CodeBlock } from '../Chat.tsx';
import { ChatList, type ListState } from '../ChatList.tsx';
import { HomeTile } from '../ListRow.tsx';
import { KageAvatar } from '../Avatar.tsx';
import { StepsLine } from '../Steps.tsx';
import { DecisionStack, type Decision } from '../Decision.tsx';
import { Composer } from '../Composer.tsx';
import { useAttachments } from '../useAttachments.ts';
import { ChatProblem, TurnSkeleton } from '../Thread.tsx';
import { longRun, manyRows, recentRows, runSteps } from './fixtures.ts';
import { toRow } from './rows.ts';
import { Block } from './Block.tsx';
import styles from './components.module.css';

const none = () => undefined;
const home = <HomeTile mark={<KageAvatar size={48} radius={12} />} name="Kage" word="kage" count={1} countLabel="1 decision" onSelect={none} />;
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
            <ChatList home={home} state={list.state} current="r3" empty="Nothing here yet. Chats, Slack threads and checks show up here as Kage works." onSelect={none} onSearch={none} onNewChat={none} onRetry={none} />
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

const longQuestion = 'Three things are waiting: release the browser tools, publish the sign-in page, and open read-only keys. Which of them may go out tonight?';
const own = (hint: string) => ({ hint, text: '', onText: none, onSend: none });
const asks: Decision[] = [
  { id: 'a', question: 'Reuse the saved search key and start the sign-in?', from: '#website', age: '4m ago', icon: 'channel', accent: 'blue', answers: [{ label: 'Yes, reuse it and start the sign-in' }, { label: 'No, leave it as is' }], ownWords: own('Or write your own answer'), note: 'Kage replies in #website, where others can read it.', onAnswer: none, onOpen: none, onDismiss: none },
  { id: 'b', question: longQuestion, from: 'Direct message with Alexandria Montgomery-Okonkwo', age: '2h ago', icon: 'dm', accent: 'violet', answers: [{ label: 'All three' }, { label: 'The release and the page, not the keys' }, { label: 'Only the release' }, { label: 'None of them' }], ownWords: own('Or write your own answer'), onAnswer: none, onOpen: none, onDismiss: none },
  { id: 'c', question: 'Which day works for the demo?', from: 'Kage', age: '1d ago', icon: 'words', accent: 'ember', answers: [], ownWords: own('Write your answer'), onAnswer: none, onDismiss: none },
];

function Decisions() {
  const [busy, setBusy] = useState<string>(), [typed, setTyped] = useState<Record<string, string>>({}), [first, second] = asks;
  if (!first || !second) return null;
  return (
    <Block title="Decisions: several, sending, failed, approval, answered">
      <div className={styles.well}>
        <DecisionStack decisions={asks.map(d => ({ ...d, busy: d.id === 'a' ? busy : undefined, onAnswer: setBusy, ownWords: d.ownWords && { ...d.ownWords, text: typed[d.id] ?? '', onText: (text: string) => setTyped(t => ({ ...t, [d.id]: text })), onSend: setBusy } }))} />
        <DecisionStack decisions={[{ ...first, busy: 'No, leave it as is' }]} />
        <DecisionStack decisions={[{ ...second, problem: 'Kage did not get your answer. Try again.' }]} />
        <DecisionStack decisions={[{ id: 'd', question: 'Kage wants to use Bash: restart the production dialer', from: '#calls', age: '1m ago', icon: 'channel', accent: 'blue', buttons: true, detail: <CodeBlock code="systemctl restart dialer --now && journalctl -u dialer -n 50 --no-pager" />, answers: [{ label: 'Allow once' }, { label: 'Always allow this' }, { label: 'Deny' }], note: 'This is irreversible.', onAnswer: none }]} />
        <DecisionStack decisions={asks.slice(1)} done={[{ id: 'a', text: 'You answered “Yes, reuse it and start the sign-in”' }]} />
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
