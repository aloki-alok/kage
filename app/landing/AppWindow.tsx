import { useEffect, useRef, useState, type RefObject } from 'react';
import { KageAvatar } from '../design/Avatar.tsx';
import { Markdown } from '../design/Chat.tsx';
import { ChatList } from '../design/ChatList.tsx';
import { Composer } from '../design/Composer.tsx';
import { DecisionStack } from '../design/Decision.tsx';
import { Frame } from '../design/Frame.tsx';
import { HomeTile, OwnerRow, type ListRowData } from '../design/ListRow.tsx';
import { StepsLine } from '../design/Steps.tsx';
import { ChatHead, Column, ComposerDock, KageTurn, OwnerTurn } from '../design/Thread.tsx';
import { ASK, LIVE, STEPS, type Answer, type Task } from './useTask.ts';
import styles from './landing.module.css';

const none = () => undefined;
const DEMO = 'This page is a demo, so nothing runs here. Set up Kage and ask the same thing on your own computer.';
const ROWS: readonly (ListRowData & { ask: string; answer: string })[] = [
  { id: 'refund', icon: 'channel', accent: 'violet', title: 'Refund for order 88213 came back twice', time: '4m', place: 'In #support', unread: true, ask: 'Refund for order 88213 came back twice. Can you check?', answer: 'The card got one refund. The store sent the same email twice, so it only looked like two. I replied in the thread.' },
  { id: 'flaky', icon: 'code', accent: 'green', title: 'Fix the flaky retry test', time: '20m', place: 'Pull request in shop/billing', ask: 'Fix the flaky retry test', answer: 'The test waited on the real clock. It now uses a fake one, and it passed 50 runs in a row.' },
  { id: 'invoice', icon: 'mail', accent: 'blue', title: 'Send the June invoice again', time: '1h', place: 'Email', ask: 'Send the June invoice again', answer: 'Sent to the same address, with the June invoice attached.' },
  { id: 'status', icon: 'sched', accent: 'teal', title: 'Check that the status page is up', time: '1h', place: 'Runs every hour', ask: 'Check every hour that the status page is up', answer: 'It is up. I will write here only if it goes down.' },
  { id: 'notes', icon: 'meet', accent: 'honey', title: 'Notes from the Monday planning call', time: 'Mon', place: 'Google Meet', ask: 'Join the planning call and take notes', answer: 'Two decisions and three tasks came out of the call. The notes are in your chat.' },
  { id: 'dinner', icon: 'dm', accent: 'pink', title: 'Move dinner to 8 and tell everyone', time: 'Sun', place: 'WhatsApp', ask: 'Move dinner to 8 and tell everyone', answer: 'The booking is now 20:00, and all four people have the new time.' },
];

const AFTER: Record<Answer, string> = {
  'Merge it': 'Merged and deployed. Checkout has answered every request since, and I will look again in 10 minutes.',
  'Not yet': 'Nothing is merged. The fix waits on `fix/order-amount` until you say so.',
};

function Work({ task }: { task: Task }) {
  const live = task.step < STEPS.length, answer = task.answer;
  return (
    <>
      <OwnerTurn>{ASK}</OwnerTurn>
      <KageTurn>
        <StepsLine state={live ? 'live' : 'done'} summary={live ? LIVE[task.step]! : 'Read the deploy, changed 3 files and ran 48 tests'} steps={STEPS.slice(0, task.step)} open={live} />
        {task.found && <Markdown text={task.found} />}
        {task.asked && <DecisionStack done={answer ? [{ id: 'merge', text: answer === 'Merge it' ? 'You said: Merge it' : 'You said: Not yet' }] : []} decisions={answer ? [] : [{
          id: 'merge', question: 'Merge the fix and deploy it?', from: 'Kage', icon: 'code', accent: 'ember', buttons: true, detail: 'It goes live for every customer.',
          answers: [{ label: 'Merge it' }, { label: 'Not yet', tone: 'outline' }], onAnswer: label => task.reply(label as Answer),
        }]} />}
        {answer && <Markdown text={AFTER[answer]} />}
      </KageTurn>
    </>
  );
}

const EARLIER: readonly { ask: string; answer: string }[] = [
  { ask: 'What came in overnight?', answer: 'Three things, and one needs you:\n\n- The backup finished at 02:10.\n- A customer asked about a late refund. I replied with the date.\n- **The price email waits for your yes.** It goes to 1,200 people.' },
  { ask: 'Hold the email until Thursday. And watch the 14:05 deploy for me.', answer: 'The email is on hold, and I will ask you again on Thursday at 9. I am watching the deploy and will call you if something breaks.' },
];

function Turns({ ask, answer }: { ask: string; answer: string }) {
  return <div className={styles.turns}><OwnerTurn>{ask}</OwnerTurn><KageTurn><Markdown text={answer} /></KageTurn></div>;
}

function useNewestInView(box: RefObject<HTMLDivElement | null>, seen: string) {
  const follows = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const stop = new AbortController(), listen = { signal: stop.signal, passive: true, capture: true };
    el.addEventListener('wheel', event => { if (event.deltaY < 0) follows.current = false; }, listen);
    el.addEventListener('touchmove', () => { follows.current = false; }, listen);
    el.addEventListener('scroll', ({ target }) => { if (target instanceof Element && target.scrollHeight - target.scrollTop - target.clientHeight < 8) follows.current = true; }, listen);
    return () => stop.abort();
  }, [box]);
  useEffect(() => {
    const scroller = box.current?.querySelector('[data-scroller]');
    if (scroller && seen && follows.current) scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
  }, [box, seen]);
}

export function AppWindow({ task, onCall }: { task: Task; onCall: (() => void) | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');
  const [said, setSaid] = useState<readonly string[]>([]);
  const [chat, setChat] = useState<string>();
  const other = ROWS.find(row => row.id === chat), goHome = () => setChat(undefined);
  const waiting = task.asked && !task.answer, sent = task.step >= 0;
  useNewestInView(box, chat ? '' : `${task.step} ${task.words >> 3} ${task.asked} ${task.answer} ${said.length}`);
  const tell = (text: string) => { setChat(undefined); setSaid([...said, text]); };
  const send = () => { if (draft.trim()) { tell(draft.trim()); setDraft(''); } };
  const startTyping = () => { goHome(); box.current?.querySelector<HTMLElement>('[data-composer]')?.focus({ preventScroll: true }); };
  const home = <HomeTile mark={<KageAvatar size={48} radius={12} />} name="Kage" word="kage" count={waiting ? 1 : 0} countLabel="1 decision" current={!other} onSelect={goHome} />;
  const foot = <OwnerRow name="Sam Rivera" note="Kage is on" onSettings={() => tell('Open settings')} />;
  return (
    <div ref={box} className={styles.window} data-cast="15" data-round="18">
      <Frame side={<ChatList home={home} foot={foot} state={{ kind: 'ready', rows: ROWS }} empty="" current={chat} onSelect={setChat} onSearch={() => tell('Search my chats')} onNewChat={startTyping} onRetry={none} />}>
        <ChatHead title={other?.title ?? 'Kage'} />
        <Column>
          {other ? <><OwnerTurn>{other.ask}</OwnerTurn><KageTurn><p>{other.answer}</p></KageTurn></> : <>{EARLIER.map(turn => <Turns key={turn.ask} {...turn} />)}{sent && <Work task={task} />}</>}
          {!other && said.map((text, i) => <Turns key={i} ask={text} answer={DEMO} />)}
        </Column>
        <ComposerDock><Composer value={draft} placeholder="Message Kage" onChange={setDraft} onSend={send} onTalk={onCall} /></ComposerDock>
      </Frame>
    </div>
  );
}
