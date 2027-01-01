import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icon } from '../design/Icon.tsx';
import { useName } from '../design/named.ts';
import { Attachments, Bubble, Markdown, ThreadBefore } from '../design/Chat.tsx';
import { StepsLine } from '../design/Steps.tsx';
import { ChatProblem, KageTurn, TurnSkeleton } from '../design/Thread.tsx';
import { Button } from '../design/Button.tsx';
import { askerName } from '../hub-client/details.ts';
import type { SavedFile, ThreadLine } from '../../src/core/app-contract.ts';
import { dayDividers, thinking, type ChatItem } from '../hub-client/chat.ts';
import { heardIn, repliedSince, sayAgain } from '../hub-client/announce.ts';
import { firstUnseen } from '../hub-client/unseen.ts';
import { attachment, fileViews, type FactsOf } from './fileViews.tsx';
import { seenMark, type SideRow } from '../hub-client/sidebar.ts';
import type { ChatState } from './useChatLog.ts';
import { useWorkOpen } from './useWorkOpen.ts';
import type { Mark } from './useJump.ts';
import { stepRows } from './step-rows.ts';
import { writePref } from '../host/prefs.ts';
import styles from './App.module.css';
import { clip, emojify } from '../text/emoji.ts';
import { APP_GONE, HUB_DOWN, SIGNED_OUT } from '../hub-client/words.ts';
import { startAgain } from '../design/still-press.ts';

export const PROBLEMS: Record<NonNullable<ChatState['problem']>['kind'], string> = {
  'signed-out': SIGNED_OUT,
  'hub-down': HUB_DOWN,
  closed: APP_GONE,
  failed: 'Could not load this chat. Try again in a moment.',
};

export const unreadWhy = ({ log, problem }: ChatState) => (!log && problem?.kind === 'failed' ? problem.why : undefined);

const LONG = 600;
function Asked({ text, who, files = [], before = [], names, factsOf, shown }: { shown?: boolean; text: string; who?: string | undefined; files?: readonly SavedFile[]; before?: readonly ThreadLine[]; names: Names; factsOf: FactsOf }) {
  const [all, setAll] = useState(false);
  const long = text.length > LONG && !all && !shown;
  return (
    <div className={styles.folded}>
      <ThreadBefore lines={before.map(line => ({ ...line, who: askerName(line.who, names) ?? '' }))} />
      {who && <span className={styles.who}>{who}</span>}
      {text && <Bubble>{long ? `${clip(text, LONG).trimEnd()}…` : text}</Bubble>}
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
      <summary><Icon name="next" size={12} /><span>{first}</span></summary>
      <p>{text.slice(first.length).trim()}</p>
    </details>
  );
}

type Names = (id: string) => string | undefined;

function Summary({ text, names }: { text: string; names: Names }) {
  return (
    <details className={styles.wake}>
      <summary><Icon name="next" size={12} /><span>{`${useName()}'s summary`}</span></summary>
      <div className={`${styles.note} ${styles.summaryBody}`}><Markdown text={text} names={names} /></div>
    </details>
  );
}

function Item({ item, open, runLabel, onOpen, names, onContinue, factsOf, shown }: { shown?: boolean; item: ChatItem; open: boolean; runLabel?: string | undefined; onOpen: (key: string) => void; names: Names; onContinue?: ((detail: string) => void) | undefined; factsOf: FactsOf }) {
  switch (item.kind) {
    case 'asked': return <Asked text={item.text} who={askerName(item.who, names)} files={item.files} before={item.before} names={names} factsOf={factsOf} shown={shown ?? false} />;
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

function toEnd(end: Element | null, behavior: ScrollBehavior = 'auto') {
  startAgain();
  end?.scrollIntoView({ block: 'end', behavior });
}

function useStickToEnd(count: number, sent: object | undefined) {
  const end = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    if (el.closest('[data-scroller]')?.hasAttribute('data-kept')) atEnd.current = false;
    const watch = new IntersectionObserver(([seen]) => {
      atEnd.current = seen?.isIntersecting ?? true;
      setAway(!atEnd.current);
    }, { root: el.closest('[data-scroller]'), rootMargin: '0px 0px 80px 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (atEnd.current) toEnd(end.current);
  }, [count]);
  useLayoutEffect(() => {
    if (sent) toEnd(end.current);
  }, [sent]);
  useEffect(() => {
    const root = end.current?.closest('[data-scroller]');
    if (!root || typeof ResizeObserver === 'undefined') return;
    const follow = () => { if (atEnd.current) toEnd(end.current); };
    const observer = new ResizeObserver(follow);
    observer.observe(root);
    if (root.firstElementChild) observer.observe(root.firstElementChild);
    return () => observer.disconnect();
  }, []);
  const jump = useCallback(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    toEnd(end.current, still ? 'auto' : 'smooth');
  }, []);
  return { end, away, jump, atEnd };
}


function useShowMark(mark: Mark | undefined, atEnd: RefObject<boolean>) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mark) return;
    atEnd.current = false;
    const frame = requestAnimationFrame(() => {
      const box = el.current, root = box?.closest('[data-scroller]');
      if (!box || !root) return;
      startAgain();
      box.scrollIntoView({ block: box.offsetHeight > root.clientHeight / 2 ? 'start' : 'center' });
      box.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [mark]);
  return el;
}

function useEarlierOnScroll(state: ChatState & { earlier: () => void }, hidden: boolean) {
  const top = useRef<HTMLDivElement>(null);
  const fromBottom = useRef<number>(undefined);
  const from = state.log?.from ?? 0, can = !hidden && (from > 0 || Boolean(state.log?.prev)) && !state.loadingEarlier, { earlier } = state;
  const load = useCallback(() => {
    const box = top.current?.closest('[data-scroller]');
    if (box) fromBottom.current = box.scrollHeight - box.scrollTop;
    earlier();
  }, [earlier]);
  useLayoutEffect(() => {
    const box = top.current?.closest('[data-scroller]');
    if (box && fromBottom.current !== undefined) { startAgain(); box.scrollTop = box.scrollHeight - fromBottom.current; }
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

const UNREAD = 'sent, not read yet';

type BodyProps = { state: ChatState & { earlier: () => void; retry: () => void }; items: ChatItem[]; working: boolean; pending?: { text: string; held?: true; sending?: true } | undefined; queued?: readonly { text: string }[]; who?: string; open?: string | undefined; onOpen: (key: string | undefined) => void; onContinue?: (detail: string) => void; before?: ReactNode; after: ReactNode[]; names: Names; quiet?: ReactNode; waiting?: number; seenAt?: number; seenKey?: string; seenFloor?: number; runLabel?: string | undefined; mark?: Mark | undefined; rest?: ReactNode };

export function Body({ state, items, working, pending, queued = [], open, onOpen, onContinue, before, after, names, quiet, waiting = 0, seenAt = 0, seenKey, seenFloor = 0, runLabel, who = 'Kage', mark, rest }: BodyProps) {
  const busy = Boolean(state.log) && thinking(items, working, pending && !pending.sending ? { held: pending.held === true } : undefined);
  const { end, away, jump, atEnd } = useStickToEnd((rest ? 0 : items.length) + (pending ? 1 : 0) + queued.length + after.length + (busy ? 1 : 0), pending);
  const earlier = useEarlierOnScroll(state, Boolean(rest));
  const marked = useShowMark(mark, atEnd);
  const days = dayDividers(items);
  const unread = unreadWhy(state);
  const factsOf: FactsOf = ref => state.log?.files?.[ref];
  const newKey = firstUnseen(items, seenAt);
  const [liveMsg, setLiveMsg] = useState('');
  const { view, onWork } = useWorkOpen(items, open, onOpen);
  const prevLive = useRef({ ...heardIn(seenKey, items, Boolean(state.log)), waiting });
  useEffect(() => {
    const prev = prevLive.current;
    if (repliedSince(prev, seenKey, items)) setLiveMsg(was => sayAgain(was, `${who} replied`));
    if (waiting > prev.waiting) setLiveMsg(was => sayAgain(was, `${who} needs you. ${waiting} waiting.`));
    prevLive.current = { ...heardIn(seenKey, items, Boolean(state.log)), waiting };
  }, [items, seenKey, waiting]);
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
      {!rest && state.log && (state.log.from > 0 || state.log.prev) && <div ref={earlier.top} className={styles.earlier}><Button tone="quiet" size="small" busy={state.loadingEarlier} onClick={earlier.load}>Show earlier messages</Button></div>}
      {unread && <ChatProblem text={unread} onRetry={state.retry} retrying={state.retrying ?? false} />}
      {!state.log && !state.problem ? <TurnSkeleton /> : rest ?? items.map(item => {
        const day = days.get(item.key);
        return (
          <Fragment key={item.key}>
            {day && <div className={styles.day}>{day}</div>}
            {newKey === item.key && <div className={styles.day}>New since you left</div>}
            <div ref={mark?.item === item.key ? marked : undefined} className={mark?.item === item.key ? styles.found : styles.turn} tabIndex={mark?.item === item.key ? -1 : undefined}>
              <Item item={item} open={view(item).open} runLabel={runLabel} onOpen={onWork} names={names} onContinue={onContinue} factsOf={factsOf} shown={mark?.item === item.key} />
            </div>
          </Fragment>
        );
      })}
      {quiet}
      {after}
      {queued.map((sent, i) => <div key={`queued-${i}`} className={styles.pending}><Bubble>{emojify(sent.text)}{' '}<span className={styles.pendingTag}>{UNREAD}</span></Bubble></div>)}
      {pending && <div className={styles.pending}><Bubble>{emojify(pending.text)}{' '}{(pending.sending || working || queued.length > 0) && <span className={styles.pendingTag}>{pending.sending ? 'sending' : UNREAD}</span>}</Bubble></div>}
      {busy && <KageTurn><StepsLine summary="Thinking" state="live" steps={[]} /></KageTurn>}
      {pending?.held && <p className={styles.held}>Waiting. This chat is open in your terminal, so Kage reads this when you close it there.</p>}
      <div ref={end} className={styles.end} data-follows-end />
      <div className={styles.latestRail} data-shown={away || undefined} aria-hidden={!away}>
        {waiting > 0
          ? <button type="button" className={styles.needsPill} aria-label={`Go to ${waiting} waiting`} tabIndex={away ? 0 : -1} onClick={jump}><Icon name="latest" size={14} /><span>{waiting === 1 ? '1 decision' : `${waiting} decisions`}</span></button>
          : <button type="button" className={styles.latest} aria-label="Go to the latest message" title="Go to the latest message" tabIndex={away ? 0 : -1} onClick={jump}><Icon name="latest" size={16} /></button>}
      </div>
    </>
  );
}

export function TroubleNotes({ rows, onConnectors }: { rows: SideRow[]; onConnectors?: (() => void) | undefined }) {
  return rows.map(c => (
    <KageTurn key={c.key}>
      <p>{c.title} needs a look before I can use it again.</p>
      {onConnectors && <div><Button tone="outline" size="sm" onClick={onConnectors}>Open connectors</Button></div>}
    </KageTurn>
  ));
}
