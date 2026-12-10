import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Attachments, Bubble, CodeBlock, Markdown, StepLine, ThreadBefore, type Attachment } from '../design/Chat.tsx';
import { Composer } from '../design/Composer.tsx';
import { Banner, Skeleton } from '../design/Feedback.tsx';
import { Button, IconButton } from '../design/Button.tsx';
import { Glyph } from '../design/Glyph.tsx';
import { AskCard, AnsweredAsk } from '../design/AskCard.tsx';
import { Message } from '../design/Message.tsx';
import { Menu } from '../design/Menu.tsx';
import type { Manage } from './useManage.ts';
import { PanelBody, PanelHead, PanelLine, PanelSection } from '../design/Panel.tsx';
import { MAIN_CHAT, type AppCard, type SavedFile, type ThreadLine } from '../../src/core/app-contract.ts';
import { act, cardsIn, chatItems, dayDividers, thinking, type ChatItem, type Note, type WorkStep } from '../hub-client/chat.ts';
import { asksIn, chatKeyOf, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { ApprovalCard } from './ApprovalCard.tsx';
import { DetailsPanel } from './Details.tsx';
import { useChatLog, type ChatState } from './useChatLog.ts';
import { readPref, writePref } from '../host/prefs.ts';
import styles from './App.module.css';

type Work = Extract<ChatItem, { kind: 'work' }>;

const PROBLEMS: Record<NonNullable<ChatState['problem']>['kind'], string> = {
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

function Item({ item, open, onOpen, names }: { item: ChatItem; open: boolean; onOpen: (key: string) => void; names: Names }) {
  switch (item.kind) {
    case 'asked': return <Asked text={item.text} who={item.who} files={item.files} before={item.before} />;
    case 'sent': return <Attachments files={[attachment(item)]} side="start" />;
    case 'wake': return <Wake text={item.text} />;
    case 'summary': return <Summary text={item.text} names={names} />;
    case 'note':
    case 'reply': return <Message time={clock(item.at)}><Markdown text={item.text} names={names} /></Message>;
    case 'work': return <StepLine state={item.state} text={item.summary} took={item.took} open={open} onOpen={() => onOpen(item.key)} />;
  }
}

function StepDetail({ step }: { step: WorkStep }) {
  const result = step.result;
  const shots = result?.images ? `${result.images} screenshot${result.images === 1 ? '' : 's'}` : undefined;
  return (
    <PanelSection title={step.title ? `${step.tool} · ${step.title}` : step.tool} aside={shots}>
      <CodeBlock code={step.detail} wrap />
      {!result && <PanelLine mark="work">Running</PanelLine>}
      {result && result.failed && <PanelLine mark="failed">Failed</PanelLine>}
      {result?.text && <CodeBlock code={result.text} wrap />}
    </PanelSection>
  );
}

function StepsView({ works, onBack, onClose }: { works: Work[]; onBack: () => void; onClose: () => void }) {
  const title = works.length === 1 ? works[0]!.summary : 'Every step';
  return (
    <>
      <PanelHead title={title} aside={works.length === 1 ? works[0]!.took : undefined} onBack={onBack} onClose={onClose} />
      <PanelBody>{works.flatMap(w => w.steps).map(step => <StepDetail key={step.id} step={step} />)}</PanelBody>
    </>
  );
}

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
  const jump = useCallback(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    end.current?.scrollIntoView({ block: 'end', behavior: still ? 'auto' : 'smooth' });
  }, []);
  return { end, away, jump };
}


function useEarlierOnScroll(state: ChatState & { earlier: () => void }) {
  const top = useRef<HTMLDivElement>(null);
  const fromBottom = useRef<number>(undefined);
  const from = state.log?.from ?? 0, can = from > 0 && !state.loadingEarlier, { earlier } = state;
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

type BodyProps = { state: ChatState & { earlier: () => void }; items: ChatItem[]; working: boolean; pending?: { text: string; held?: true }; problem?: string; open?: string; onOpen: (key: string) => void; after: ReactNode[]; names: Names; quiet?: string };

function Body({ state, items, working, pending, problem, open, onOpen, after, names, quiet }: BodyProps) {
  const busy = Boolean(state.log) && thinking(items, working, pending && { held: pending.held === true });
  const { end, away, jump } = useStickToEnd(items.length + (pending ? 1 : 0) + after.length + (busy ? 1 : 0), pending);
  const earlier = useEarlierOnScroll(state);
  const days = dayDividers(items);
  const trouble = problem ?? (state.problem && (state.problem.kind === 'failed' ? state.problem.why : PROBLEMS[state.problem.kind]));
  return (
    <>
      {trouble && <div className={styles.banner}><Banner>{trouble}</Banner></div>}
      {state.log && state.log.from > 0 && <div ref={earlier.top} className={styles.earlier}><Button tone="quiet" size="small" busy={state.loadingEarlier} onClick={earlier.load}>Show earlier messages</Button></div>}
      {!state.log && !state.problem ? <Skeleton lines={[55, 0, 95, 88, 92, 60]} /> : items.map(item => {
        const day = days.get(item.key);
        return (
          <Fragment key={item.key}>
            {day && <div className={styles.day}>{day}</div>}
            <Item item={item} open={open === item.key} onOpen={onOpen} names={names} />
          </Fragment>
        );
      })}
      {state.log && !items.length && !after.length && quiet && <p className={styles.quiet}>{quiet}</p>}
      {after}
      {pending && <div className={styles.pending}><Bubble>{pending.text}</Bubble></div>}
      {busy && <StepLine state="live" text="Thinking" />}
      {pending?.held && <p className={styles.held}>Waiting. This chat is open in your terminal, so Kage reads this when you close it there.</p>}
      <div ref={end} className={styles.end} />
      <div className={styles.latestRail} data-shown={away || undefined} aria-hidden={!away}>
        <button type="button" className={styles.latest} aria-label="Go to the latest message" title="Go to the latest message" tabIndex={away ? 0 : -1} onClick={jump}><Glyph name="latest" /></button>
      </div>
    </>
  );
}

type Send = { draft: string; sending: boolean; pending?: { text: string; session?: string; askedAt: number; held?: true }; problem?: string };

function useStopKeys(working: boolean, stop: () => void) {
  useEffect(() => {
    if (!working) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const esc = event.key === 'Escape' && !event.defaultPrevented && event.target instanceof HTMLTextAreaElement;
      if (!esc && !(event.key === '.' && event.metaKey)) return;
      event.preventDefault();
      stop();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [working, stop]);
}

const DETAILS_KEY = 'kage.details';
function useDetailsOpen() {
  const [open, setOpen] = useState(() => readPref(DETAILS_KEY) === 'open');
  const set = useCallback((next: boolean) => {
    setOpen(next);
    writePref(DETAILS_KEY, next ? 'open' : 'closed');
  }, []);
  const hide = useCallback(() => setOpen(false), []);
  return [open, set, hide] as const;
}

const ago = (meta: string) => (/^\d+[mh]$/.test(meta) ? `asked ${meta} ago` : meta === 'now' ? 'asked just now' : `asked ${meta}`);

function heading(row: SideRow): { title: string; sub?: string } {
  switch (row.kind) {
    case 'main': return { title: 'Kage', sub: 'Main chat. Everything for you lands here.' };
    case 'needs': return { title: row.title, sub: ago(row.meta) };
    default: return { title: row.title, sub: row.sub };
  }
}

const placeOf = (sidebar: Sidebar, key: string) => sidebar.chats.flatMap(g => g.rows).find(r => r.key === key || r.opens?.includes(key))?.title;

type Props = { side: SideParts; manage: Manage; row: SideRow; sidebar: Sidebar; asks: readonly SideRow[]; cards: AppCard[]; notes: Note[]; names: Record<string, string>; onOpen: (row: SideRow) => void; onAnswered: (id: string) => void; runnerFix?: string };

export function ChatScreen({ side, manage, row, sidebar, asks, cards, notes, names, onOpen, onAnswered, runnerFix }: Props) {
  const key = chatKeyOf(row, sidebar.known), working = row.mark === 'work';
  const state = useChatLog(key);
  const entries = state.log?.entries ?? [];
  const items = chatItems(entries, working, key === MAIN_CHAT ? notes : []);
  const asked = entries.filter(e => e.kind === 'asked').length;
  const [send, setSend] = useState<Send>({ draft: '', sending: false });
  const [steps, setSteps] = useState<string>();
  const [detailsOpen, setDetailsOpen, hideDetails] = useDetailsOpen();
  const works = items.filter((i): i is Work => i.kind === 'work');
  const shownSteps = steps === 'all' ? works : works.filter(w => w.key === steps);
  const sent = send.pending;
  const pending = sent && sent.session === state.log?.session && asked <= sent.askedAt ? sent : undefined;

  useEffect(() => { setSteps(undefined); setSend({ draft: '', sending: false }); }, [key]);

  async function tell() {
    const text = send.draft.trim();
    if (send.sending) return;
    if (!text) return;
    setSend(s => ({ ...s, sending: true, problem: undefined }));
    const r = await act('tell', { key, text });
    setSend(s => (r.ok ? { draft: '', sending: false, pending: { text, session: state.log?.session, askedAt: asked, ...(r.held && { held: r.held }) } } : { ...s, sending: false, problem: r.why }));
  }
  const stop = () => void act('end', { key, cut: true }).then(r => setSend(s => ({ ...s, problem: r.ok ? undefined : r.why })));
  const panelOpen = shownSteps.length > 0 || detailsOpen;
  useStopKeys(working, stop);

  const after: ReactNode[] = [];
  const questions = asksIn(asks, row).map(n => n.title);
  const waits = [
    ...cardsIn(cards, { key, opens: row.opens }).map(card => <ApprovalCard key={card.id} card={card} place={card.key === key ? undefined : placeOf(sidebar, card.key)} onAnswered={onAnswered} />),
    ...(send.pending && questions.length ? [<AnsweredAsk key="ask" text="Sent" />] : questions.map(q => <AskCard key={`ask-${q}`} tag="Kage asked you" question={q} actions={null} />)),
  ];
  if (waits.length) after.push(<div key="waits" className={styles.waits}>{waits}</div>);
  const offline = state.problem && state.problem.kind !== 'failed' ? PROBLEMS[state.problem.kind] : undefined;
  const { title, sub } = heading(row);
  const panel = shownSteps.length
    ? <StepsView works={shownSteps} onBack={() => { setSteps(undefined); setDetailsOpen(true); }} onClose={() => { setSteps(undefined); setDetailsOpen(false); }} />
    : <DetailsPanel row={{ ...row, key }} entries={entries} whole={state.log ? state.log.from === 0 : undefined} cards={cards} sidebar={sidebar} onOpen={onOpen} onSteps={() => setSteps('all')} onClose={() => setDetailsOpen(false)} />;
  const rowMenu = manage.menuFor(row, false);
  const more = rowMenu && <Menu items={rowMenu} trigger={<IconButton label="More"><Glyph name="dots" /></IconButton>} />;
  const toggle = <IconButton label={detailsOpen ? 'Hide details' : 'Show details'} pressed={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}><Glyph name="panel" /></IconButton>;
  return (
    <Shell
      side={side}
      title={title}
      sub={sub}
      tools={<>{more}{toggle}</>}
      composer={<Composer value={send.draft} onChange={draft => setSend(s => ({ ...s, draft }))} onSend={() => void tell()} onStop={stop} working={working} busy={send.sending} placeholder={questions.length && !send.pending ? 'Answer Kage' : row.kind === 'main' ? 'Ask kage to do something' : 'Reply to Kage'} offline={offline} focusOn={key} />}
      panel={panel}
      panelOpen={panelOpen}
      onClosePanel={() => (shownSteps.length ? setSteps(undefined) : hideDetails())}
    >
      <Body state={state} items={items} working={working} pending={pending} problem={send.problem ?? (runnerFix && `Kage can't run Claude Code right now. ${runnerFix}`)} open={steps} onOpen={k => setSteps(s => (s === k ? undefined : k))} after={after} names={id => names[id]} quiet={row.kind === 'kagelet' || row.kind === 'job' ? `${row.title} has not run here yet.` : undefined} />
    </Shell>
  );
}
