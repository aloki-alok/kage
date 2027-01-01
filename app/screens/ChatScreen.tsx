import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { ACCENT, chatIcon } from './chat-look.ts';
import { Icon } from '../design/Icon.tsx';
import { Sheet } from '../design/Dialog.tsx';
import { Composer } from '../design/Composer.tsx';
import { IconButton } from '../design/Button.tsx';
import { Menu } from '../design/Menu.tsx';
import type { Manage } from './useManage.ts';
import { MAIN_CHAT, isSlackThreadKey, type AppCard, type ChatEntry } from '../../src/core/app-contract.ts';
import { chatItems, type Note } from '../hub-client/chat.ts';
import { outbox } from './app-outbox.ts';
import { placeIn, stillWaiting, type Ask } from './outbox.ts';
import { chatKeyOf, nothingListed, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { Body, PROBLEMS, TroubleNotes, unreadWhy } from './ChatBody.tsx';
import { Waits } from './WaitCards.tsx';
import { useWaits } from './useWaits.ts';
import { hasCards, homeHeldBy, quietLine } from './chat-quiet.ts';
import { HomeRest, ShowChat, useRest } from './HomeRest.tsx';
import { ChatEmpty } from '../design/Thread.tsx';
import { usePhone } from '../design/phone.ts';
import { DetailsBody, detailsTitle } from './Details.tsx';
import { useChatLog, type ChatState } from './useChatLog.ts';
import { useJump } from './useJump.ts';
import { AwaySummary } from './AwaySummary.tsx';
import { seenAt as readSeen } from './SidebarNav.tsx';
import { readPref } from '../host/prefs.ts';
import { CLAUDE_MISSING, ClaudeMissing } from './ClaudeMissing.tsx';
import { FirstWords, useAccept, useFirstOffer } from './FirstJob.tsx';
import type { Claude } from './useClaude.ts';
import { useStopping } from './useStopping.ts';
import styles from './App.module.css';
import { activeThreads } from '../hub-client/threads.ts';
import { there } from '../hub-client/computer.ts';
import { HUB_DOWN } from '../hub-client/words.ts';
import { StartKage } from './StartKage.tsx';

function useStopKeys(working: boolean, stop: () => void) {
  useEffect(() => {
    if (!working) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('[role="dialog"]')) return;
      if (!(event.key === '.' && event.metaKey)) return;
      event.preventDefault();
      stop();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [working, stop]);
}

const ago = (meta: string) => (/^\d+[mh]$/.test(meta) ? `asked ${meta} ago` : meta === 'now' ? 'asked just now' : `asked ${meta}`);

function heading(row: SideRow, name: string): { title: string; sub?: string } {
  switch (row.kind) {
    case 'main': return { title: name };
    case 'needs': { const place = row.place ?? row.sub; return { title: row.title, sub: place ? `${place} · ${ago(row.meta)}` : ago(row.meta) }; }
    default: return { title: row.title, sub: row.sub };
  }
}

function doing({ offline, working, tasks }: { offline: boolean; working: boolean; tasks: number }): string {
  if (offline) return 'Not answering';
  if (tasks) return tasks === 1 ? 'Working on 1 task' : `Working on ${tasks} tasks`;
  return working ? 'Working' : `Ready on ${there('this Mac')}`;
}

type Props = { list?: { asked: boolean; show: (on: boolean) => void }; onStarted: () => void; side: SideParts; manage: Manage; row: SideRow; sidebar: Sidebar; asks: readonly SideRow[]; cards: AppCard[]; notes: Note[]; names: Record<string, string>; onOpen: (row: SideRow & { opening?: true }) => void; onConnectors?: () => void; runnerFix?: string; hubOffline?: string; notice?: string | undefined; talkBar?: ReactNode; onTalk?: ((key: string, title: string) => void) | undefined; name: string; mark: string; claude?: Claude | undefined; onAdvance?: (row: SideRow) => void; onLeft?: (() => void) | undefined };

function useTell(key: string, { log, asks, asked }: { log: ChatState['log']; asks: readonly Ask[]; asked: number }, onOpen: Props['onOpen']) {
  const out = useSyncExternalStore(outbox.watch, () => outbox.of(key)), { draft, held, problem } = out;
  const here = useRef<string | undefined>(undefined);
  useEffect(() => {
    here.current = key;
    return () => { here.current = undefined; };
  }, [key]);
  useEffect(() => { if (log) outbox.forgetRead(key, { session: log.session, asks }); }, [key, log, out]);
  async function tell(readyMade?: string) {
    const started = await outbox.send(key, { asks, asked, session: log?.session, next: log?.next }, readyMade);
    if (started && here.current === key) onOpen({ kind: 'chat', key: started.key, opening: true, title: 'Private chat', connector: 'mac', mark: started.held ? 'held' : 'queued', meta: '' });
  }
  const attach = { ...held, add: (files: File[]) => outbox.addFiles(key, files), remove: (index: number) => outbox.removeFile(key, index) };
  return { draft, write: (text: string) => outbox.write(key, text), sending: held.sending, problem, out, tell, attach };
}

function useSeen(key: string) {
  const [seenAt, setSeenAt] = useState(0);
  useEffect(() => {
    const seen = Number(readPref(`kage.seen.${key}`) ?? 0);
    setSeenAt(Number.isFinite(seen) ? seen : 0);
  }, [key]);
  return seenAt;
}

function workingOf(row: SideRow, entries: readonly ChatEntry[]) {
  if (row.mark === 'work' || row.mark === 'queued' || row.mark === 'held') return true;
  const resultIds = new Set(entries.flatMap(e => (e.kind === 'result' ? [e.of] : [])));
  return row.mark === 'needs' && entries.some(e => e.kind === 'step' && !resultIds.has(e.id));
}

const useItems = (entries: readonly ChatEntry[] | undefined, working: boolean, notes: Note[] | undefined) =>
  useMemo(() => chatItems(entries ?? [], working, notes), [entries, working, notes]);

function troubleOf(problem: ChatState['problem'], sendProblem: string | undefined, runnerFix: string | undefined, hubOffline: string | undefined, name: string): [string | undefined, string | undefined] {
  const offline = hubOffline ?? (problem && problem.kind !== 'failed' ? PROBLEMS[problem.kind] : undefined);
  const failedWhy = problem?.kind === 'failed' ? problem.why : undefined;
  return [offline, offline ?? failedWhy ?? sendProblem ?? (runnerFix ? `${name} can't run Claude Code right now. ${runnerFix}` : undefined)];
}

const isArchived = (sidebar: Sidebar, row: SideRow) => row.kind === 'chat' && sidebar.archived.some(r => r.kind === 'chat' && r.key === row.key);

function useLeaves(left: { key: string } | undefined, key: string, onLeft: (() => void) | undefined) {
  const seen = useRef(left);
  useEffect(() => {
    if (left === seen.current) return;
    seen.current = left;
    if (left?.key === key) onLeft?.();
  }, [left]);
}

function useOpenWork(key: string) {
  const [open, setOpen] = useState<string>();
  useEffect(() => setOpen(undefined), [key]);
  return [open, setOpen] as const;
}

function Nothing({ main, phone, runLabel, name }: { main: boolean; phone: boolean; runLabel: string | undefined; name: string }) {
  const line = runLabel ? `${runLabel} has not run here yet.` : 'No messages yet.';
  return phone ? <ChatEmpty title="No messages yet">{runLabel ? line : main ? `Ask ${name} to do something.` : 'Send one to start.'}</ChatEmpty> : <p className={styles.quiet}>{line}</p>;
}

type NoticesProps = { claude: Claude | undefined; name: string; line: ReactNode; down: boolean; onStarted: () => void; found: string | undefined };

function Notices({ claude, name, line, down, onStarted, found }: NoticesProps) {
  return <>
    {claude && <ClaudeMissing claude={claude} name={name} />}
    {line && <div className={styles.statusbar} role="alert">{line}{down && <StartKage onStarted={onStarted} />}</div>}
    {found && <div className={styles.statusbar} role="status">{found}</div>}
  </>;
}

export function ChatScreen({ list, side, manage, row, sidebar, asks, cards, notes, names, onOpen, onConnectors, runnerFix, hubOffline, notice, onStarted, talkBar, onTalk, name, mark, claude, onAdvance = onOpen, onLeft }: Props) {
  const key = chatKeyOf(row, sidebar.known);
  const state = useChatLog(key, side.phone !== undefined);
  const entries = state.log?.entries ?? [];
  const working = workingOf(row, entries);
  const items = useItems(state.log?.entries, working, key === MAIN_CHAT ? notes : undefined);
  const found = useJump(key, state, items);
  const mine = entries.flatMap(e => (e.kind === 'asked' ? [{ at: e.at, text: e.text }] : []));
  const { draft, write, sending, problem: sendProblem, out, tell, attach } = useTell(key, { log: state.log, asks: mine, asked: placeIn(entries, mine) }, onOpen);
  const seenAt = useSeen(key);
  const [openWork, toggleWork] = useOpenWork(key);
  const phone = usePhone();
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => setDetailsOpen(false), [key]);
  const sent = stillWaiting(out, { session: state.log?.session, asks: mine }), pending = sent.at(-1);
  const { stop, stopping } = useStopping(key, working);
  useStopKeys(working, stop);
  const waits = useWaits({ sidebar, asks, cards, row, chat: key, pendingSent: Boolean(pending && !pending.sending), onAdvance, phone: side.phone !== undefined });
  const fill = (text: string) => { write(draft.trim() ? `${draft.trimEnd()}\n${text}` : text); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()); };
  const waitsNode = <Waits key="waits" stack={waits.stack} row={row} onOpen={onOpen} />;
  const trouble = row.kind === 'main' ? <TroubleNotes rows={sidebar.connectors.filter(c => c.meta === 'trouble')} onConnectors={onConnectors} /> : undefined;
  const [offline, troubleLine] = troubleOf(unreadWhy(state) ? undefined : state.problem, sendProblem, runnerFix, hubOffline, name);
  const { title, sub } = heading(row, name);
  const signedOut = claude && CLAUDE_MISSING[claude.state];
  const rowMenu = manage.menuFor(row, isArchived(sidebar, row));
  useLeaves(manage.left, row.key, onLeft);
  const more = rowMenu.length > 0 && <Menu items={rowMenu} trigger={<IconButton label="More"><Icon name="dots" size={18} /></IconButton>} />;
  const runLabel = row.kind === 'job' || row.kind === 'kagelet' ? row.title : undefined;
  const first = useFirstOffer({ offer: !phone && row.kind === 'main' && !asks.length && !cards.length && !signedOut && !offline && !sendProblem, loaded: Boolean(state.log), messages: entries.length, earlier: Boolean(state.log && (state.log.from > 0 || state.log.prev)), sending: sending || Boolean(pending) });
  const offered = useAccept(first?.offer?.task, task => void tell(task));
  const quiet = first ? undefined : <Nothing main={row.kind === 'main'} phone={phone} runLabel={runLabel} name={name} />;
  const { resting, wake } = useRest({ key, loaded: Boolean(state.log), items, busy: Boolean(row.kind !== 'main' || first || working || asks.length || cards.length || sending || pending || offline || sendProblem || signedOut || homeHeldBy({ sidebar, runnerFix, notice }) || found.mark || hasCards(waits.stack)) });
  const centred = resting && !phone;
  const onChat = items.length ? wake : undefined;
  const composer = <>
      <Notices claude={claude} name={name} line={signedOut || (phone && offline) ? undefined : troubleLine ?? notice} down={offline === HUB_DOWN} onStarted={onStarted} found={found.say} />
      {first && <FirstWords mark={mark} offer={first.offer} />}
      {talkBar}
      <Composer onTalk={onTalk && (() => onTalk(key, heading(row, name).title))} value={draft} onChange={write} onSend={() => void tell()} onStop={stop} stopping={stopping} attach={attach} working={working} busy={sending} hint={!offline && isSlackThreadKey(key) ? 'Only you see this chat. Enter sends.' : undefined} placeholder={waits.questions.length && !pending ? `Answer ${name}` : row.kind === 'main' ? `Message ${name}` : isSlackThreadKey(key) ? `Reply privately to ${name}` : `Reply to ${name}`} offline={offline} focusOn={key} offer={offered} />
      {centred && onChat && <div className={styles.restFoot}><ShowChat onChat={onChat} /></div>}
  </>;
  return (
    <Shell
      side={side}
      accent={ACCENT}
      icon={row.kind === 'main' ? 'kage' : chatIcon(row)}
      title={centred ? undefined : title}
      sub={row.kind === 'needs' ? sub : row.kind === 'main' ? doing({ offline: Boolean(offline), working, tasks: activeThreads(sidebar).length }) : undefined}
      onDetails={() => setDetailsOpen(true)}
      tools={resting ? undefined : more}
      editName={row.typed}
      onRenamed={manage.renaming === row.key ? typed => manage.rename(row, typed) : undefined}
      arriving={first && list && !list.asked && nothingListed(sidebar) ? { onList: () => list.show(true) } : undefined}
      composer={composer}
    >
      <Body state={state} mark={found.mark} items={items} working={working} pending={pending} queued={sent.slice(0, -1)} open={openWork} onOpen={toggleWork} before={trouble} onContinue={detail => fill(detail ? `Please continue. The last step failed: ${detail}` : 'Please continue from where you stopped.')} after={[waitsNode, ...(phone && row.kind === 'main' ? [<AwaySummary key="away" sidebar={sidebar} seen={readSeen} onSelect={onOpen} />] : [])]} names={id => names[id]} waiting={waits.mine.length} seenAt={seenAt} seenKey={key} seenFloor={row.at ?? 0} runLabel={runLabel} who={name} quiet={quietLine({ loaded: Boolean(state.log), items: items.length, cards: waits.stack, sending: sending || Boolean(pending), text: quiet })} rest={resting ? <HomeRest sidebar={sidebar} onOpen={onOpen} onChat={centred ? undefined : onChat} /> : undefined} />
      <Sheet open={detailsOpen} onOpenChange={setDetailsOpen} title={title} description={detailsTitle(row)}><DetailsBody row={{ ...row, key }} entries={entries} whole={state.log ? state.log.from === 0 : undefined} cards={cards} sidebar={sidebar} needs={asks} onOpen={to => { setDetailsOpen(false); onOpen(to); }} /></Sheet>
    </Shell>
  );
}
