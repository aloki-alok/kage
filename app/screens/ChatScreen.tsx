import { useEffect, useRef, useState } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { DotsThree } from '@phosphor-icons/react';
import { Sheet } from '../design/Dialog.tsx';
import { Composer } from '../design/Composer.tsx';
import { TalkBar } from '../design/TalkBar.tsx';
import type { Talk } from './useTalk.ts';
import { IconButton } from '../design/Button.tsx';
import { Menu } from '../design/Menu.tsx';
import type { Manage } from './useManage.ts';
import { MAIN_CHAT, UPLOAD_MOST_BYTES, isSlackThreadKey, type AppCard, type ChatEntry } from '../../src/core/app-contract.ts';
import { act, chatItems, type Note } from '../hub-client/chat.ts';
import { uploadFile } from '../hub-client/upload.ts';
import { useAttachments } from '../design/useAttachments.ts';
import { chatKeyOf, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { Body, PROBLEMS, TroubleNotes, Waits, useWaits } from './ChatBody.tsx';
import { DetailsBody, detailsTitle } from './Details.tsx';
import { useChatLog, type ChatState } from './useChatLog.ts';
import { readPref, writePref } from '../host/prefs.ts';
import styles from './App.module.css';

type Send = { sending: boolean; problem?: string };
type Pending = { text: string; session?: string; askedAt: number; held?: true };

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

function heading(row: SideRow): { title: string; sub?: string } {
  switch (row.kind) {
    case 'main': return { title: 'Kage' };
    case 'needs': { const place = row.place ?? row.sub; return { title: row.title, sub: place ? `${place} · ${ago(row.meta)}` : ago(row.meta) }; }
    default: return { title: row.title, sub: row.sub };
  }
}

type Props = { side: SideParts; manage: Manage; row: SideRow; sidebar: Sidebar; asks: readonly SideRow[]; cards: AppCard[]; notes: Note[]; names: Record<string, string>; onOpen: (row: SideRow & { opening?: true }) => void; onAnswered: (id: string) => void; onConnectors?: () => void; runnerFix?: string; hubOffline?: string; talk?: Talk | undefined };


function useTell(key: string, draft: string, asked: number, session: string | undefined, clearDraft: (sentRaw: string) => void, onOpen: Props['onOpen']) {
  const activeSend = useRef<symbol | undefined>(undefined);
  useEffect(() => () => { activeSend.current = undefined; }, [key]);
  const [send, setSend] = useState<Send>({ sending: false });
  const [pendings, setPendings] = useState<Record<string, Pending>>({});
  const attach = useAttachments({ most: UPLOAD_MOST_BYTES });
  useEffect(() => { setSend({ sending: false }); attach.clear(); }, [key, attach.clear]);
  async function tell() {
    const raw = draft, text = raw.trim();
    if (send.sending || (!text && !attach.files.length)) return;
    const request = activeSend.current = Symbol();
    setSend(s => ({ ...s, sending: true, problem: undefined }));
    attach.lock(true);
    const refs: string[] = [];
    for (const [index, file] of attach.files.entries()) {
      const had = attach.saved[index];
      if (had) { refs.push(had); continue; }
      attach.track(index, 0);
      const up = await uploadFile(key, file, done => attach.track(index, done));
      if (activeSend.current !== request) return;
      if ('why' in up) { attach.track(index, 'failed'); attach.lock(false); setSend({ sending: false, problem: `Could not attach ${file.name}. ${up.why}` }); return; }
      attach.keep(index, up.ref);
      refs.push(up.ref);
    }
    const r = await act(isSlackThreadKey(key) ? 'discuss' : 'tell', { key, text, ...(refs.length && { refs }) });
    if (activeSend.current !== request) return;
    attach.lock(false);
    if (r.ok) {
      clearDraft(raw);
      attach.clear();
      if (r.key && r.key !== key) onOpen({ kind: 'chat', key: r.key, opening: true, title: 'Private chat', connector: 'mac', mark: r.held ? 'held' : 'queued', meta: '' });
      else if (text) setPendings(p => ({ ...p, [key]: { text, session, askedAt: asked, ...(r.held && { held: r.held }) } }));
    }
    setSend(s => ({ ...s, sending: false, ...(r.ok ? {} : { problem: r.why }) }));
  }
  const stop = () => void act('end', { key, cut: true }).then(r => setSend(s => ({ ...s, problem: r.ok ? undefined : r.why })));
  return { send, pending: pendings[key], tell, stop, attach };
}

function useDrafts(key: string) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => {
    const saved = readPref(`kage.draft.${key}`);
    if (saved) setDrafts(d => (d[key] === undefined ? { ...d, [key]: saved } : d));
  }, [key]);
  useEffect(() => {
    for (const [k, v] of Object.entries(drafts)) writePref(`kage.draft.${k}`, v || undefined);
  }, [drafts]);
  return [drafts, setDrafts] as const;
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

function troubleOf(problem: ChatState['problem'], sendProblem: string | undefined, runnerFix: string | undefined, hubOffline: string | undefined): [string | undefined, string | undefined] {
  const offline = hubOffline ?? (problem && problem.kind !== 'failed' ? PROBLEMS[problem.kind] : undefined);
  const failedWhy = problem?.kind === 'failed' ? problem.why : undefined;
  return [offline, offline ?? failedWhy ?? sendProblem ?? (runnerFix ? `Kage can't run Claude Code right now. ${runnerFix}` : undefined)];
}

function useOpenWork(key: string) {
  const [open, setOpen] = useState<string>();
  useEffect(() => setOpen(undefined), [key]);
  return [open, setOpen] as const;
}

export function ChatScreen({ side, manage, row, sidebar, asks, cards, notes, names, onOpen, onAnswered, onConnectors, runnerFix, hubOffline, talk }: Props) {
  const endTalk = talk?.end;
  useEffect(() => () => endTalk?.(), [endTalk]);
  const key = chatKeyOf(row, sidebar.known);
  const state = useChatLog(key);
  const entries = state.log?.entries ?? [];
  const working = workingOf(row, entries);
  const items = chatItems(entries, working, key === MAIN_CHAT ? notes : []);
  const asked = entries.filter(e => e.kind === 'asked').length;
  const [drafts, setDrafts] = useDrafts(key);
  const draft = drafts[key] ?? '';
  const { send, pending: sentPending, tell, stop, attach } = useTell(key, draft, asked, state.log?.session, sentRaw => setDrafts(d => (d[key] === sentRaw ? { ...d, [key]: '' } : d)), onOpen);
  const seenAt = useSeen(key);
  const [openWork, toggleWork] = useOpenWork(key);
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => setDetailsOpen(false), [key]);
  const pending = sentPending && sentPending.session === state.log?.session && asked <= sentPending.askedAt ? sentPending : undefined;
  useStopKeys(working, stop);
  const waits = useWaits(sidebar, asks, cards, row, key, Boolean(pending), onOpen, onAnswered);
  const fill = (text: string) => { setDrafts(d => ({ ...d, [key]: text })); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()); };
  const waitsNode = <Waits key="waits" full={waits.full} done={waits.done} row={row} inboxState={waits.inboxState} onInbox={waits.inboxAct} onOpen={onOpen} onAnsweredCard={waits.advanceAfterCard} chatKey={key} onPick={fill} />;
  const trouble = row.kind === 'main' ? <TroubleNotes rows={sidebar.connectors.filter(c => c.meta === 'trouble')} onConnectors={onConnectors} /> : undefined;
  const [offline, troubleLine] = troubleOf(state.problem, send.problem, runnerFix, hubOffline);
  const { title, sub } = heading(row);
  const rowMenu = manage.menuFor(row, false);
  const more = rowMenu && <Menu items={rowMenu} trigger={<IconButton label="More"><DotsThree size={18} /></IconButton>} />;
  const runLabel = row.kind === 'job' || row.kind === 'kagelet' ? row.title : undefined;
  const quiet = runLabel ? `${runLabel} has not run here yet.` : row.kind === 'main' ? 'No messages yet. Ask Kage to do something.' : 'No messages yet.';
  return (
    <Shell
      side={side}
      title={title}
      sub={row.kind === 'needs' ? sub : undefined}
      onDetails={row.kind === 'main' ? undefined : () => setDetailsOpen(true)}
      tools={more}
      composer={<>
        {troubleLine && <div className={styles.statusbar} role="alert">{troubleLine}</div>}
        {talk?.why && <div className={styles.statusbar} role="alert">{talk.why}</div>}
        {talk?.view && <TalkBar {...talk.view} name={sidebar.pinned.title.toLowerCase()} level={talk.level} onMute={talk.mute} onMic={talk.pick} onEnd={talk.end} place={talk.key === key ? undefined : talk.place} />}
        <Composer onTalk={talk && !talk.view ? () => talk.start(key, heading(row).title) : undefined} value={draft} onChange={v => setDrafts(d => ({ ...d, [key]: v }))} onSend={() => void tell()} onStop={stop} attach={attach} working={working} busy={send.sending} hint={!offline && isSlackThreadKey(key) ? 'Only you see this chat. Enter sends.' : undefined} placeholder={waits.questions.length && !pending ? 'Answer Kage' : row.kind === 'main' ? 'Message Kage' : isSlackThreadKey(key) ? 'Reply privately to Kage' : 'Reply to Kage'} offline={offline} focusOn={key} />
      </>}
    >
      <Body state={state} items={items} working={working} pending={pending} open={openWork} onOpen={toggleWork} before={trouble} onContinue={detail => fill(detail ? `Please continue. The last step failed: ${detail}` : 'Please continue from where you stopped.')} after={[waitsNode]} names={id => names[id]} waiting={waits.mine.length} seenAt={seenAt} seenKey={key} seenFloor={row.at ?? 0} runLabel={runLabel} quiet={quiet} />
      {row.kind !== 'main' && <Sheet open={detailsOpen} onOpenChange={setDetailsOpen} title={title} description={detailsTitle(row)}><DetailsBody row={{ ...row, key }} entries={entries} whole={state.log ? state.log.from === 0 : undefined} cards={cards} sidebar={sidebar} needs={asks} onOpen={onOpen} /></Sheet>}
    </Shell>
  );
}
