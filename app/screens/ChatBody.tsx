import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, CaretRight } from '@phosphor-icons/react';
import { Attachments, Bubble, Markdown, ThreadBefore } from '../design/Chat.tsx';
import { StepsLine } from '../design/Steps.tsx';
import { KageTurn, TurnSkeleton } from '../design/Thread.tsx';
import { Button } from '../design/Button.tsx';
import { AnsweredAsk } from '../design/AskCard.tsx';
import { WaitCard } from './WaitCards.tsx';
import { askerName } from '../hub-client/details.ts';
import type { AppCard, SavedFile, ThreadLine } from '../../src/core/app-contract.ts';
import { act, dayDividers, thinking, type ChatItem } from '../hub-client/chat.ts';
import { attachment, fileViews, type FactsOf } from './fileViews.tsx';
import { nextWait, rowId, seenMark, waitRow, waitsOf, type SideRow, type Sidebar, type Wait } from '../hub-client/sidebar.ts';
import type { ChatState } from './useChatLog.ts';
import { useWorkOpen } from './useWorkOpen.ts';
import { stepRows } from './step-rows.ts';
import { writePref } from '../host/prefs.ts';
import styles from './App.module.css';

export const PROBLEMS: Record<NonNullable<ChatState['problem']>['kind'], string> = {
  'signed-out': 'The app is signed out. Run kage app in your terminal to sign in again.',
  'hub-down': 'Kage is not running on this Mac. Your chats are saved. Start it with kage start.',
  closed: 'The app stopped. Run kage app in your terminal to open it again.',
  failed: 'Could not load this chat. Try again in a moment.',
};

const LONG = 600;
function Asked({ text, who, files = [], before = [], names, factsOf }: { text: string; who?: string | undefined; files?: readonly SavedFile[]; before?: readonly ThreadLine[]; names: Names; factsOf: FactsOf }) {
  const [all, setAll] = useState(false);
  const long = text.length > LONG && !all;
  return (
    <div className={styles.folded}>
      <ThreadBefore lines={before.map(line => ({ ...line, who: askerName(line.who, names) ?? '' }))} />
      {who && <span className={styles.who}>{who}</span>}
      {text && <Bubble>{long ? `${text.slice(0, LONG).trimEnd()}…` : text}</Bubble>}
      {long && <Button tone="quiet" size="small" onClick={() => setAll(true)}>Show the full message</Button>}
      {files.length > 0 && fileViews(files.map(f => attachment(f, factsOf)))}
    </div>
  );
}

function Wake({ text }: { text: string }) {
  const first = text.split('\n')[0]!;
  if (text.trim() === first.trim()) return <p className={styles.wake}>{first}</p>;
  return (
    <details className={styles.wake}>
      <summary><CaretRight size={12} /><span>{first}</span></summary>
      <p>{text.slice(first.length).trim()}</p>
    </details>
  );
}

type Names = (id: string) => string | undefined;

function Summary({ text, names }: { text: string; names: Names }) {
  return (
    <details className={styles.wake}>
      <summary><CaretRight size={12} /><span>Kage's summary</span></summary>
      <div className={`${styles.note} ${styles.summaryBody}`}><Markdown text={text} names={names} /></div>
    </details>
  );
}

function Item({ item, open, runLabel, onOpen, names, onContinue, factsOf }: { item: ChatItem; open: boolean; runLabel?: string | undefined; onOpen: (key: string) => void; names: Names; onContinue?: ((detail: string) => void) | undefined; factsOf: FactsOf }) {
  switch (item.kind) {
    case 'asked': return <Asked text={item.text} who={askerName(item.who, names)} files={item.files} before={item.before} names={names} factsOf={factsOf} />;
    case 'sent': return <>{fileViews([attachment(item, factsOf)], 'start')}</>;
    case 'wake': return <Wake text={item.text} />;
    case 'summary': return <Summary text={item.text} names={names} />;
    case 'note':
    case 'reply': return <KageTurn><Markdown text={item.text} names={names} /></KageTurn>;
    case 'work': {
      const detail = item.state === 'failed' ? item.steps.find(s => s.result?.failed)?.result?.text?.split('\n')[0]?.trim() : undefined;
      const shots = item.steps.flatMap(s => s.result?.shots ?? []);
      const outcome = item.state === 'live' ? 'running' : item.state;
      return (
        <div className={styles.work}>
          <StepsLine summary={runLabel ? `${runLabel}, ${outcome}` : item.summary} took={item.took} state={item.state} steps={stepRows(item.steps, true).rows} open={open && item.state !== 'live'} onToggle={() => onOpen(item.key)} />
          {open && shots.length > 0 && <Attachments files={shots.map(ref => attachment({ name: ref.split('/').at(-1)!, ref }, factsOf)).filter(f => !('markdown' in f))} side="start" />}
          {detail && !open && <p className={styles.failedNote}>{detail}</p>}
          {item.state === 'failed' && onContinue && <Button tone="outline" size="sm" onClick={() => onContinue(detail ?? '')}>Continue from here</Button>}
        </div>
      );
    }
  }
}

const spoken = (i: ChatItem) => i.kind === 'reply' || i.kind === 'note';

function useStickToEnd(count: number, sent: object | undefined) {
  const end = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const watch = new IntersectionObserver(([seen]) => {
      atEnd.current = seen?.isIntersecting ?? true;
      setAway(!atEnd.current);
    }, { root: el.closest('[data-scroller]'), rootMargin: '0px 0px 80px 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (atEnd.current) end.current?.scrollIntoView({ block: 'end' });
  }, [count]);
  useLayoutEffect(() => {
    if (sent) end.current?.scrollIntoView({ block: 'end' });
  }, [sent]);
  useEffect(() => {
    const root = end.current?.closest('[data-scroller]');
    if (!root || typeof ResizeObserver === 'undefined') return;
    const follow = () => { if (atEnd.current) end.current?.scrollIntoView({ block: 'end' }); };
    const observer = new ResizeObserver(follow);
    observer.observe(root);
    if (root.firstElementChild) observer.observe(root.firstElementChild);
    return () => observer.disconnect();
  }, []);
  const jump = useCallback(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    end.current?.scrollIntoView({ block: 'end', behavior: still ? 'auto' : 'smooth' });
  }, []);
  return { end, away, jump, atEnd };
}


function useEarlierOnScroll(state: ChatState & { earlier: () => void }) {
  const top = useRef<HTMLDivElement>(null);
  const fromBottom = useRef<number>(undefined);
  const from = state.log?.from ?? 0, can = (from > 0 || Boolean(state.log?.prev)) && !state.loadingEarlier, { earlier } = state;
  const load = useCallback(() => {
    const box = top.current?.closest('[data-scroller]');
    if (box) fromBottom.current = box.scrollHeight - box.scrollTop;
    earlier();
  }, [earlier]);
  useLayoutEffect(() => {
    const box = top.current?.closest('[data-scroller]');
    if (box && fromBottom.current !== undefined) box.scrollTop = box.scrollHeight - fromBottom.current;
    fromBottom.current = undefined;
  }, [from]);
  useEffect(() => { if (!state.loadingEarlier) fromBottom.current = undefined; }, [state.loadingEarlier]);
  useEffect(() => {
    const el = top.current;
    if (!el || !can) return;
    const watch = new IntersectionObserver(([seen]) => { if (seen?.isIntersecting) load(); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [can, load]);
  return { top, load };
}

type BodyProps = { state: ChatState & { earlier: () => void }; items: ChatItem[]; working: boolean; pending?: { text: string; held?: true }; open?: string | undefined; onOpen: (key: string | undefined) => void; onContinue?: (detail: string) => void; before?: ReactNode; after: ReactNode[]; names: Names; quiet?: string; waiting?: number; seenAt?: number; seenKey?: string; seenFloor?: number; runLabel?: string | undefined };

export function Body({ state, items, working, pending, open, onOpen, onContinue, before, after, names, quiet, waiting = 0, seenAt = 0, seenKey, seenFloor = 0, runLabel }: BodyProps) {
  const busy = Boolean(state.log) && thinking(items, working, pending && { held: pending.held === true });
  const { end, away, jump, atEnd } = useStickToEnd(items.length + (pending ? 1 : 0) + after.length + (busy ? 1 : 0), pending);
  const earlier = useEarlierOnScroll(state);
  const days = dayDividers(items);
  const factsOf: FactsOf = ref => state.log?.files?.[ref];
  const newKey = seenAt ? items.find((item, i) => i > 0 && 'at' in item && item.at > seenAt)?.key : undefined;
  const [liveMsg, setLiveMsg] = useState('');
  const { view, onWork } = useWorkOpen(items, open, onOpen);
  const prevLive = useRef({ n: items.length, waiting });
  useEffect(() => {
    const prev = prevLive.current;
    if (items.length > prev.n && items.at(-1) && spoken(items.at(-1)!)) setLiveMsg('Kage replied');
    if (waiting > prev.waiting) setLiveMsg(`Kage needs you. ${waiting} waiting.`);
    prevLive.current = { n: items.length, waiting };
  }, [items.length, waiting]);
  const markedFor = useRef('');
  useEffect(() => {
    if (!seenKey || !items.length) return;
    const first = markedFor.current !== seenKey;
    const mark = seenMark(atEnd.current, first, Math.max(0, ...items.map(i => ('at' in i ? i.at : 0))), seenFloor);
    if (mark) { writePref(`kage.seen.${seenKey}`, String(mark)); markedFor.current = seenKey; }
  }, [items.length, seenKey, seenFloor]);
  return (
    <>
      <div aria-live="polite" className={styles.srOnly}>{liveMsg}</div>
      {before}
      {state.log && (state.log.from > 0 || state.log.prev) && <div ref={earlier.top} className={styles.earlier}><Button tone="quiet" size="small" busy={state.loadingEarlier} onClick={earlier.load}>Show earlier messages</Button></div>}
      {!state.log && !state.problem ? <TurnSkeleton /> : items.map(item => {
        const day = days.get(item.key);
        return (
          <Fragment key={item.key}>
            {day && <div className={styles.day}>{day}</div>}
            {newKey === item.key && <div className={styles.day}>New since you left</div>}
            <Item item={item} open={view(item).open} runLabel={runLabel} onOpen={onWork} names={names} onContinue={onContinue} factsOf={factsOf} />
          </Fragment>
        );
      })}
      {state.log && !items.length && !after.length && quiet && <p className={styles.quiet}>{quiet}</p>}
      {after}
      {pending && <div className={styles.pending}><Bubble>{pending.text}{working && <span className={styles.pendingTag}> · waiting to send</span>}</Bubble></div>}
      {busy && <KageTurn><StepsLine summary="Thinking" state="live" steps={[]} /></KageTurn>}
      {pending?.held && <p className={styles.held}>Waiting. This chat is open in your terminal, so Kage reads this when you close it there.</p>}
      <div ref={end} className={styles.end} />
      <div className={styles.latestRail} data-shown={away || undefined} aria-hidden={!away}>
        {waiting > 0
          ? <button type="button" className={styles.needsPill} aria-label={`Go to ${waiting} waiting`} tabIndex={away ? 0 : -1} onClick={jump}><ArrowDown size={14} /><span>{waiting === 1 ? '1 decision' : `${waiting} decisions`}</span></button>
          : <button type="button" className={styles.latest} aria-label="Go to the latest message" title="Go to the latest message" tabIndex={away ? 0 : -1} onClick={jump}><ArrowDown size={16} /></button>}
      </div>
    </>
  );
}


export function Waits({ full, done, row, inboxState, onInbox, onOpen, onAnsweredCard, onPick, chatKey }: { full: Wait[]; done: { id: string; label: string }[]; row: SideRow; inboxState: Record<string, { busy?: 'send' | 'skip'; problem?: string }>; onInbox: (w: Wait, action: 'send' | 'skip') => void; onOpen: (row: SideRow) => void; onAnsweredCard: (id: string) => void; onPick: (text: string) => void; chatKey: string }) {
  if (!full.length && !done.length) return null;
  return (
    <>
      {full.map(w => <WaitCard key={w.id} w={w} row={row} state={inboxState[w.id]} onInbox={onInbox} onAnsweredCard={onAnsweredCard} onOpen={onOpen} onPick={onPick} answerable={w.key === chatKey} />)}
      {done.map(d => <AnsweredAsk key={`done-${d.id}`} text={d.label} />)}
    </>
  );
}

export function useWaits(sidebar: Sidebar, asks: readonly SideRow[], cards: AppCard[], row: SideRow, key: string, pendingSent: boolean, onAdvance?: (row: SideRow) => void, onAnswered?: (id: string) => void) {
  const [doneWaits, setDoneWaits] = useState<Record<string, { label: string; chat: string }>>({});
  const [inboxState, setInboxState] = useState<Record<string, { busy?: 'send' | 'skip'; problem?: string }>>({});
  useEffect(() => { setDoneWaits({}); setInboxState({}); }, [key]);
  async function inboxAct(w: Wait, action: 'send' | 'skip') {
    setInboxState(s => ({ ...s, [w.id]: { busy: action } }));
    const r = await act('inbox', { thread: w.key, when: new Date(w.at).toISOString(), action });
    if (r.ok) {
      setDoneWaits(s => ({ ...s, [w.id]: { label: action === 'send' ? 'Draft sent' : 'Marked done', chat: key } }));
      setInboxState(s => { const { [w.id]: _drop, ...rest } = s; return rest; });
      const next = waitsOf(sidebar, asks, cards).find(x => x.id !== w.id && !doneWaits[x.id]);
      const target = next?.row ?? next?.need;
      if (target) onAdvance?.(target);
    } else {
      setInboxState(s => ({ ...s, [w.id]: { problem: r.why } }));
    }
  }
  const allWaits = waitsOf(sidebar, asks, cards).filter(w => !doneWaits[w.id]);
  const inChat = (w: Wait) => (w.row ? rowId(w.row) === rowId(row) || w.key === key : w.key === key);
  const mine = row.kind === 'main' ? allWaits : allWaits.filter(inChat);
  const questions = mine.filter(w => w.kind === 'question');
  const full = pendingSent && questions.length ? mine.filter(w => w.kind === 'card') : mine;
  const done = Object.entries(doneWaits).filter(([, d]) => d.chat === key).map(([id, d]) => ({ id, label: d.label }));
  const advanceAfterCard = (id: string) => {
    onAnswered?.(id);
    const target = waitRow(nextWait(waitsOf(sidebar, asks, cards.filter(c => c.id !== id)).filter(w => !doneWaits[w.id])));
    if (target) onAdvance?.(target);
    else document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus();
  };
  return { mine, questions, full, done, inboxState, inboxAct, advanceAfterCard };
}

export function TroubleNotes({ rows, onConnectors }: { rows: SideRow[]; onConnectors?: (() => void) | undefined }) {
  return rows.map(c => (
    <KageTurn key={c.key}>
      <p>{c.title} needs a look before I can use it again.</p>
      {onConnectors && <div><Button tone="outline" size="sm" onClick={onConnectors}>Open connectors</Button></div>}
    </KageTurn>
  ));
}
