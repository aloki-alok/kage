import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Attachments, Bubble, Markdown, StepLine, ThreadBefore, type Attachment } from '../design/Chat.tsx';
import { Skeleton } from '../design/Feedback.tsx';
import { Button } from '../design/Button.tsx';
import { Glyph } from '../design/Glyph.tsx';
import { Message } from '../design/Message.tsx';
import { AskCard, AnsweredAsk } from '../design/AskCard.tsx';
import { ApprovalCard } from './ApprovalCard.tsx';
import type { AppCard, SavedFile, ThreadLine } from '../../src/core/app-contract.ts';
import { act, dayDividers, thinking, type ChatItem } from '../hub-client/chat.ts';
import { ageLabel, nextWait, rowId, waitRow, waitsOf, type SideRow, type Sidebar, type Wait } from '../hub-client/sidebar.ts';
import type { ChatState } from './useChatLog.ts';
import { writePref } from '../host/prefs.ts';
import styles from './App.module.css';

export const PROBLEMS: Record<NonNullable<ChatState['problem']>['kind'], string> = {
  'signed-out': 'The app is signed out. Run kage app in your terminal to sign in again.',
  'hub-down': 'Kage is not running on this Mac. Your chats are saved. Start it with kage start.',
  closed: 'The app stopped. Run kage app in your terminal to open it again.',
  failed: 'Could not load this chat. Try again in a moment.',
};

const LONG = 600;
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const PICTURE = /\.(png|jpe?g|gif|webp)$/i;

function attachment({ name, ref }: Omit<SavedFile, 'type'>): Attachment {
  return ref && PICTURE.test(ref) ? { name, picture: `/api/file?ref=${encodeURIComponent(ref)}` } : { name };
}

function Asked({ text, who, files = [], before = [] }: { text: string; who?: string; files?: readonly SavedFile[]; before?: readonly ThreadLine[] }) {
  const [all, setAll] = useState(false);
  const long = text.length > LONG && !all;
  return (
    <div className={styles.folded}>
      <ThreadBefore lines={before} />
      {who && <span className={styles.who}>{who}</span>}
      {text && <Bubble>{long ? `${text.slice(0, LONG).trimEnd()}…` : text}</Bubble>}
      {long && <Button tone="quiet" size="small" onClick={() => setAll(true)}>Show the full message</Button>}
      {files.length > 0 && <Attachments files={files.map(attachment)} />}
    </div>
  );
}

function Wake({ text }: { text: string }) {
  const first = text.split('\n')[0]!;
  if (text.trim() === first.trim()) return <p className={styles.wake}>{first}</p>;
  return (
    <details className={styles.wake}>
      <summary><Glyph name="next" /><span>{first}</span></summary>
      <p>{text.slice(first.length).trim()}</p>
    </details>
  );
}

type Names = (id: string) => string | undefined;

function Summary({ text, names }: { text: string; names: Names }) {
  return (
    <details className={styles.wake}>
      <summary><Glyph name="next" /><span>Kage's summary</span></summary>
      <div className={`${styles.note} ${styles.summaryBody}`}><Markdown text={text} names={names} /></div>
    </details>
  );
}

type Burst = { head: boolean; tight: boolean; time?: string };

function Item({ item, open, onOpen, names, burst, onContinue }: { item: ChatItem; open: boolean; onOpen: (key: string) => void; names: Names; burst?: Burst; onContinue?: (detail: string) => void }) {
  switch (item.kind) {
    case 'asked': return <Asked text={item.text} who={item.who} files={item.files} before={item.before} />;
    case 'sent': return <Attachments files={[attachment(item)]} side="start" />;
    case 'wake': return <Wake text={item.text} />;
    case 'summary': return <Summary text={item.text} names={names} />;
    case 'note':
    case 'reply': return <Message time={burst?.time} head={burst?.head ?? true} tight={burst?.tight ?? false}><Markdown text={item.text} names={names} /></Message>;
    case 'work': {
      const detail = item.state === 'failed' ? item.steps.find(s => s.result?.failed)?.result?.text?.split('\n')[0]?.trim() : undefined;
      return (
        <div>
          <StepLine state={item.state} text={item.summary} took={item.took} lines={item.steps.map(s => s.title || s.tool)} open={open} onOpen={() => onOpen(item.key)} />
          {detail && <p className={styles.failedNote}>{detail}</p>}
          {item.state === 'failed' && onContinue && <Button tone="quiet" size="small" onClick={() => onContinue(detail ?? '')}>Continue from here</Button>}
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

type BodyProps = { state: ChatState & { earlier: () => void }; items: ChatItem[]; working: boolean; pending?: { text: string; held?: true }; open?: string; onOpen: (key: string) => void; onContinue?: (detail: string) => void; before?: ReactNode; after: ReactNode[]; names: Names; quiet?: string; waiting?: number; seenAt?: number; seenKey?: string };

export function Body({ state, items, working, pending, open, onOpen, onContinue, before, after, names, quiet, waiting = 0, seenAt = 0, seenKey }: BodyProps) {
  const busy = Boolean(state.log) && thinking(items, working, pending && { held: pending.held === true });
  const { end, away, jump, atEnd } = useStickToEnd(items.length + (pending ? 1 : 0) + after.length + (busy ? 1 : 0), pending);
  const earlier = useEarlierOnScroll(state);
  const days = dayDividers(items);
  const newKey = seenAt ? items.find((item, i) => i > 0 && 'at' in item && item.at > seenAt)?.key : undefined;
  const [liveMsg, setLiveMsg] = useState('');
  const prevLive = useRef({ n: items.length, waiting });
  useEffect(() => {
    const prev = prevLive.current;
    if (items.length > prev.n && items.at(-1) && spoken(items.at(-1)!)) setLiveMsg('Kage replied');
    if (waiting > prev.waiting) setLiveMsg(`Kage needs you. ${waiting} waiting.`);
    prevLive.current = { n: items.length, waiting };
  }, [items.length, waiting]);
  useEffect(() => {
    if (!seenKey || !atEnd.current) return;
    const maxAt = Math.max(0, ...items.map(i => ('at' in i ? i.at : 0)));
    if (maxAt) writePref(`kage.seen.${seenKey}`, String(maxAt));
  }, [items.length, seenKey]);
  return (
    <>
      <div aria-live="polite" className={styles.srOnly}>{liveMsg}</div>
      {before}
      {state.log && (state.log.from > 0 || state.log.prev) && <div ref={earlier.top} className={styles.earlier}><Button tone="quiet" size="small" busy={state.loadingEarlier} onClick={earlier.load}>Show earlier messages</Button></div>}
      {!state.log && !state.problem ? <Skeleton lines={[55, 0, 95, 88, 92, 60]} /> : items.map((item, i) => {
        const day = days.get(item.key);
        const nextItem = items[i + 1];
        const burst: Burst | undefined = spoken(item) ? {
          head: !(i > 0 && spoken(items[i - 1]!)),
          tight: nextItem !== undefined && spoken(nextItem),
          ...((!nextItem || !spoken(nextItem)) && 'at' in item && { time: clock(item.at) }),
        } : undefined;
        return (
          <Fragment key={item.key}>
            {day && <div className={styles.day}>{day}</div>}
            {newKey === item.key && <div className={styles.day}>New since you left</div>}
            <Item item={item} open={open === item.key} onOpen={onOpen} names={names} burst={burst} onContinue={onContinue} />
          </Fragment>
        );
      })}
      {state.log && !items.length && !after.length && quiet && <p className={styles.quiet}>{quiet}</p>}
      {after}
      {pending && <div className={styles.pending}><Bubble>{pending.text}{working && <span className={styles.pendingTag}> · waiting to send</span>}</Bubble></div>}
      {busy && <StepLine state="live" text="Thinking" />}
      {pending?.held && <p className={styles.held}>Waiting. This chat is open in your terminal, so Kage reads this when you close it there.</p>}
      <div ref={end} className={styles.end} />
      <div className={styles.latestRail} data-shown={away || undefined} aria-hidden={!away}>
        {waiting > 0
          ? <button type="button" className={styles.needsPill} aria-label={`Go to ${waiting} waiting`} tabIndex={away ? 0 : -1} onClick={jump}><Glyph name="needs" /><span>Needs you · {waiting} waiting</span></button>
          : <button type="button" className={styles.latest} aria-label="Go to the latest message" title="Go to the latest message" tabIndex={away ? 0 : -1} onClick={jump}><Glyph name="latest" /></button>}
      </div>
    </>
  );
}


function FullWait({ w, row, state, onInbox, onAnsweredCard, draft, onPick, answerable }: { w: Wait; row: SideRow; state?: { busy?: 'send' | 'skip'; problem?: string }; onInbox: (w: Wait, action: 'send' | 'skip') => void; onAnsweredCard: (id: string) => void; draft: string; onPick: (text: string) => void; answerable: boolean }) {
  if (w.kind === 'card' && w.card) {
    const place = w.card.place ? (w.row && rowId(w.row) !== rowId(row) ? `${w.row.title} · ${w.card.place}` : w.card.place) : w.row && rowId(w.row) !== rowId(row) ? w.row.title : undefined;
    return <ApprovalCard card={w.card} place={place} onAnswered={onAnsweredCard} />;
  }
  const sending = state?.busy === 'send', skipping = state?.busy === 'skip';
  return (
    <AskCard
      tag="Kage asked you"
      age={w.at ? ageLabel(w.at, Date.now()) : undefined}
      question={w.headline}
      why={state?.problem}
      actions={w.draft
        ? <><Button tone="quiet" size="small" busy={skipping} disabled={state?.busy !== undefined} onClick={() => onInbox(w, 'skip')}>Done elsewhere</Button><Button tone="primary" size="small" busy={sending} disabled={state?.busy !== undefined} onClick={() => onInbox(w, 'send')}>Send draft</Button></>
        : <Button tone="quiet" size="small" busy={skipping} disabled={state?.busy !== undefined} onClick={() => onInbox(w, 'skip')}>Done elsewhere</Button>}
    >
      <QuestionBody w={w} draft={draft} onPick={onPick} answerable={answerable} />
    </AskCard>
  );
}

function QuestionBody({ w, draft, onPick, answerable }: { w: Wait; draft: string; onPick: (text: string) => void; answerable: boolean }) {
  if (w.draft) return <div><div className={styles.draftBox}>{w.draft}</div>{w.like && <p className={styles.draftLike}>Like your reply: “{w.like}”</p>}</div>;
  if (!w.options) return <p className={styles.draftLike}>Type your answer in the box below. Kage reads it in this thread.</p>;
  if (!answerable) return <div className={styles.options}>{w.options.map(o => <span key={o} className={styles.optionText}>{o}</span>)}<p className={styles.draftLike}>Open the thread to pick one.</p></div>;
  return (
    <div className={styles.options} role="radiogroup" aria-label="Suggested answers">
      {w.options.map(o => <label key={o} className={styles.option}><input type="radio" name={w.id} checked={draft === o} onChange={() => onPick(o)} />{o}</label>)}
      <p className={styles.draftLike}>Pick one, or type your own below.</p>
    </div>
  );
}

export function Waits({ full, pointers, answered, done, row, inboxState, onInbox, onOpen, onAnsweredCard, draft, onPick, chatKey }: { full: Wait[]; pointers: Wait[]; answered: boolean; done: { id: string; label: string }[]; row: SideRow; inboxState: Record<string, { busy?: 'send' | 'skip'; problem?: string }>; onInbox: (w: Wait, action: 'send' | 'skip') => void; onOpen: (row: SideRow) => void; onAnsweredCard: (id: string) => void; draft: string; onPick: (text: string) => void; chatKey: string }) {
  if (!full.length && !pointers.length && !answered && !done.length) return null;
  return (
    <>
      <div className={styles.waitsHead}>Waiting on you ({full.length + pointers.length})</div>
      {pointers.map(w => (
        <div key={w.id} className={styles.pointerRow}>
          <span className={styles.bang}><Glyph name="needs" /></span>
          <div className={styles.pointerText}><b>{w.kind === 'card' ? `Permission needed: ${w.headline}` : `Kage asked: ${w.headline}`}</b><span>{w.place ?? w.row?.place ?? ''}{w.at ? ` · asked ${ageLabel(w.at, Date.now())} ago` : ''}</span></div>
          {w.link && <a className={styles.slackLink} href={w.link} target="_blank" rel="noreferrer">Slack</a>}
          {w.kind === 'question' && <Button tone="quiet" size="small" busy={inboxState[w.id]?.busy === 'skip'} disabled={inboxState[w.id]?.busy !== undefined} title="Mark handled outside Kage" onClick={() => onInbox(w, 'skip')}>Done</Button>}
          <Button tone="plain" size="small" onClick={() => w.row && onOpen(w.row)}>Open thread</Button>
        </div>
      ))}
      {answered && <AnsweredAsk text="Sent" />}
      {full.map(w => <div key={w.id} className={styles.wait}><FullWait w={w} row={row} state={inboxState[w.id]} onInbox={onInbox} onAnsweredCard={onAnsweredCard} draft={draft} onPick={onPick} answerable={w.key === chatKey} /></div>)}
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
  const pointers: Wait[] = [];
  const questions = mine.filter(w => w.kind === 'question');
  const full = pendingSent && questions.length ? mine.filter(w => w.kind === 'card') : mine;
  const done = Object.entries(doneWaits).filter(([, d]) => d.chat === key).map(([id, d]) => ({ id, label: d.label }));
  const advanceAfterCard = (id: string) => {
    onAnswered?.(id);
    const target = waitRow(nextWait(waitsOf(sidebar, asks, cards.filter(c => c.id !== id)).filter(w => !doneWaits[w.id])));
    if (target) onAdvance?.(target);
    else document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus();
  };
  return { mine, questions, pointers, full, done, inboxState, inboxAct, advanceAfterCard };
}

export function HomeSections({ troubleRows, workingRows, spend, onOpen, onConnectors }: { troubleRows: SideRow[]; workingRows: SideRow[]; spend?: { today: number; turns: number }; onOpen: (row: SideRow) => void; onConnectors?: () => void }) {
  return (
    <>
      {troubleRows.map(c => (
        <div key={c.key} className={styles.pointerRow}>
          <span className={styles.bang}>!</span>
          <div className={styles.pointerText}><b>{c.title} needs a look</b><span>Connector trouble</span></div>
          {onConnectors && <Button tone="plain" size="small" onClick={onConnectors}>Fix</Button>}
        </div>
      ))}
      {workingRows.length > 0 && <div className={styles.waitsHead}>Working now</div>}
      {workingRows.map(r => (
        <div key={rowId(r)} className={styles.pointerRow}>
          <div className={styles.pointerText}><b>{r.title}</b><span>{r.sub ?? r.place ?? ''}</span></div>
          <Button tone="plain" size="small" onClick={() => onOpen(r)}>Open</Button>
        </div>
      ))}
      {spend && <p className={styles.quiet}>Today {usdOf(spend.today)} spent · {spend.turns} turns</p>}
    </>
  );
}

const usdOf = (n: number) => `$${n.toFixed(2)}`;
