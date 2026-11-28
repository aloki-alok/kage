import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Shell } from '../design/Shell.tsx';
import { Bubble, CodeBlock, Markdown, StepLine } from '../design/Chat.tsx';
import { Composer } from '../design/Composer.tsx';
import { Banner, EmptyState, Skeleton } from '../design/Feedback.tsx';
import { Button } from '../design/Button.tsx';
import { PanelBody, PanelHead, PanelLine, PanelSection } from '../design/Panel.tsx';
import { MAIN_CHAT, type AppCard } from '../../src/core/app-contract.ts';
import { act, cardsIn, chatItems, type ChatItem, type Note, type WorkStep } from '../hub-client/chat.ts';
import { ApprovalCard } from './ApprovalCard.tsx';
import type { SideRow } from '../hub-client/sidebar.ts';
import { useChatLog, type ChatState } from './useChatLog.ts';
import styles from './App.module.css';

type Work = Extract<ChatItem, { kind: 'work' }>;

const PROBLEMS: Record<NonNullable<ChatState['problem']>['kind'], string> = {
  'signed-out': 'The app is signed out. Run kage app in your terminal to sign in again.',
  'hub-down': 'Kage is not running on this Mac. Your chats are saved. Start it with kage start.',
  closed: 'The app stopped. Run kage app in your terminal to open it again.',
  failed: 'Kage could not show this chat.',
};

const LONG = 600;

function Asked({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  if (text.length <= LONG || all) return <Bubble>{text}</Bubble>;
  return (
    <div className={styles.folded}>
      <Bubble>{`${text.slice(0, LONG).trimEnd()}…`}</Bubble>
      <Button tone="quiet" size="small" onClick={() => setAll(true)}>Show all {text.length.toLocaleString()} characters</Button>
    </div>
  );
}

function Item({ item, open, onOpen }: { item: ChatItem; open: boolean; onOpen: (key: string) => void }) {
  switch (item.kind) {
    case 'asked': return <Asked text={item.text} />;
    case 'note': case 'reply': return <Markdown text={item.text} />;
    case 'work': return <StepLine state={item.state} text={item.summary} took={item.took} open={open} onOpen={() => onOpen(item.key)} />;
  }
}

function StepDetail({ step }: { step: WorkStep }) {
  const result = step.result;
  const shots = result?.images ? `${result.images} screenshot${result.images === 1 ? '' : 's'}` : undefined;
  return (
    <PanelSection title={step.title ? `${step.tool} · ${step.title}` : step.tool} aside={shots}>
      <CodeBlock code={step.detail} />
      {!result && <PanelLine mark="work">Running</PanelLine>}
      {result && result.failed && <PanelLine mark="failed">Failed</PanelLine>}
      {result?.text && <CodeBlock code={result.text} />}
    </PanelSection>
  );
}

function StepsPanel({ work, onClose }: { work: Work; onClose: () => void }) {
  return (
    <>
      <PanelHead title={work.summary} aside={work.took} onClose={onClose} />
      <PanelBody>
        {work.steps.map(step => <StepDetail key={step.id} step={step} />)}
      </PanelBody>
    </>
  );
}

function useStickToEnd(count: number) {
  const end = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const watch = new IntersectionObserver(([seen]) => { atEnd.current = seen?.isIntersecting ?? true; });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (atEnd.current) end.current?.scrollIntoView({ block: 'end' });
  }, [count]);
  return end;
}

export type Cards = { all: AppCard[]; placeOf: (key: string) => string | undefined; answered: (id: string) => void };

function Body({ state, items, pending, problem, open, onOpen, asking, cards }: { state: ChatState; items: ChatItem[]; pending?: string; problem?: string; open?: string; onOpen: (key: string) => void; asking: boolean; cards: ReactNode[] }) {
  const end = useStickToEnd(items.length + (pending ? 1 : 0) + cards.length);
  let content: ReactNode;
  if (!state.log && !state.problem) content = <Skeleton lines={[55, 0, 95, 88, 92, 60]} />;
  else if (state.log && !items.length && !cards.length) content = asking
    ? <EmptyState glyph="hi" lead="Kage asked you this in Slack">Answer here, and Kage picks it up in that thread.</EmptyState>
    : <EmptyState glyph="hi" lead="Ask Kage anything">It answers here, and you can watch every step it takes.</EmptyState>;
  else content = items.map(item => <Item key={item.key} item={item} open={open === item.key} onOpen={onOpen} />);
  const trouble = problem ?? (state.problem && (state.problem.kind === 'failed' ? state.problem.why : PROBLEMS[state.problem.kind]));
  return (
    <>
      {trouble && <div className={styles.banner}><Banner>{trouble}</Banner></div>}
      {content}
      {cards}
      {pending && <div className={styles.pending}><Bubble>{pending}</Bubble></div>}
      <div ref={end} />
    </>
  );
}

type Send = { draft: string; sending: boolean; pending?: { text: string; session?: string; askedAt: number }; problem?: string };

function useStopKeys(working: boolean, panelOpen: boolean, stop: () => void) {
  useEffect(() => {
    if (!working) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const esc = event.key === 'Escape' && !panelOpen && !event.defaultPrevented;
      if (!esc && !(event.key === '.' && event.metaKey)) return;
      event.preventDefault();
      stop();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [working, panelOpen, stop]);
}

export function ChatScreen({ nav, tools, chat, working, cards, notes }: { nav: ReactNode; tools: ReactNode; chat: SideRow; working: boolean; cards: Cards; notes: Note[] }) {
  const state = useChatLog(chat.key);
  const entries = state.log?.entries ?? [];
  const items = chatItems(entries, working, chat.key === MAIN_CHAT ? notes : []);
  const asked = entries.filter(e => e.kind === 'asked').length;
  const [send, setSend] = useState<Send>({ draft: '', sending: false });
  const [open, setOpen] = useState<string>();
  const work = items.find((i): i is Work => i.kind === 'work' && i.key === open);
  const sent = send.pending;
  const pending = sent && sent.session === state.log?.session && asked <= sent.askedAt ? sent.text : undefined;

  useEffect(() => { setOpen(undefined); setSend({ draft: '', sending: false }); }, [chat.key]);

  async function tell() {
    const text = send.draft.trim();
    if (!text || send.sending) return;
    setSend(s => ({ ...s, sending: true, problem: undefined }));
    const r = await act('tell', { key: chat.key, text });
    setSend(s => (r.ok ? { draft: '', sending: false, pending: { text, session: state.log?.session, askedAt: asked } } : { ...s, sending: false, problem: r.why }));
  }
  const stop = () => void act('end', { key: chat.key, cut: true }).then(r => setSend(s => ({ ...s, problem: r.ok ? undefined : r.why })));
  useStopKeys(working, Boolean(work), stop);

  const shown = cardsIn(cards.all, chat).map(card =>
    <ApprovalCard key={card.id} card={card} place={chat.key === MAIN_CHAT ? cards.placeOf(card.key) : undefined} onAnswered={cards.answered} />);
  const offline = state.problem && state.problem.kind !== 'failed' ? PROBLEMS[state.problem.kind] : undefined;
  return (
    <Shell
      nav={nav}
      title={chat.title}
      sub={chat.meta}
      tools={tools}
      composer={<Composer value={send.draft} onChange={draft => setSend(s => ({ ...s, draft }))} onSend={() => void tell()} onStop={stop} working={working} busy={send.sending} placeholder="Reply to Kage" offline={offline} />}
      panel={work && <StepsPanel work={work} onClose={() => setOpen(undefined)} />}
      panelOpen={Boolean(work)}
      onClosePanel={() => setOpen(undefined)}
    >
      <Body asking={chat.mark === 'needs' && !send.pending} state={state} items={items} pending={pending} problem={send.problem} open={open} onOpen={key => setOpen(o => (o === key ? undefined : key))} cards={shown} />
    </Shell>
  );
}
