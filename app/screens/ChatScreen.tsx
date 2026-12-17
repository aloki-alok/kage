import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { KageAvatar } from '../design/Avatar.tsx';
import { rowTile } from './rowTile.tsx';
import { CodeBlock } from '../design/Chat.tsx';
import { Composer } from '../design/Composer.tsx';
import { IconButton } from '../design/Button.tsx';
import { Glyph } from '../design/Glyph.tsx';
import { Menu } from '../design/Menu.tsx';
import type { Manage } from './useManage.ts';
import { PanelBody, PanelHead, PanelLine, PanelSection } from '../design/Panel.tsx';
import { MAIN_CHAT, isSlackThreadKey, type AppCard, type ChatEntry } from '../../src/core/app-contract.ts';
import { act, chatItems, type ChatItem, type Note, type WorkStep } from '../hub-client/chat.ts';
import { uploadFile } from '../hub-client/upload.ts';
import { useAttachments } from '../design/useAttachments.ts';
import { chatKeyOf, rowId, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { Body, PROBLEMS, Waits, HomeSections, useWaits } from './ChatBody.tsx';
import { DetailsPanel, useSpend } from './Details.tsx';
import { useChatLog, type ChatState } from './useChatLog.ts';
import { readPref, writePref } from '../host/prefs.ts';
import styles from './App.module.css';

type Work = Extract<ChatItem, { kind: 'work' }>;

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

const DETAILS_KEY = 'kage.details';
function useDetailsOpen() {
  const preferred = () => matchMedia('(min-width: 1100px)').matches && readPref(DETAILS_KEY) !== 'closed';
  const [open, setOpen] = useState(preferred);
  useEffect(() => {
    const wide = matchMedia('(min-width: 1100px)');
    const reset = () => setOpen(preferred());
    wide.addEventListener('change', reset);
    return () => wide.removeEventListener('change', reset);
  }, []);
  const set = useCallback((next: boolean) => {
    setOpen(next);
    if (matchMedia('(min-width: 1100px)').matches) writePref(DETAILS_KEY, next ? 'open' : 'closed');
  }, []);
  const hide = useCallback(() => set(false), [set]);
  return [open, set, hide] as const;
}

const ago = (meta: string) => (/^\d+[mh]$/.test(meta) ? `asked ${meta} ago` : meta === 'now' ? 'asked just now' : `asked ${meta}`);

function heading(row: SideRow): { title: string; sub?: string } {
  switch (row.kind) {
    case 'main': return { title: 'Kage' };
    case 'needs': { const place = row.place ?? row.sub; return { title: row.title, sub: place ? `${place} · ${ago(row.meta)}` : ago(row.meta) }; }
    default: return { title: row.title, sub: row.sub };
  }
}

type Props = { side: SideParts; manage: Manage; row: SideRow; sidebar: Sidebar; asks: readonly SideRow[]; cards: AppCard[]; notes: Note[]; names: Record<string, string>; onOpen: (row: SideRow & { opening?: true }) => void; onAnswered: (id: string) => void; onConnectors?: () => void; runnerFix?: string; hubOffline?: string };


function useTell(key: string, draft: string, asked: number, session: string | undefined, clearDraft: (sentRaw: string) => void, onOpen: Props['onOpen']) {
  const activeSend = useRef<symbol | undefined>(undefined);
  useEffect(() => () => { activeSend.current = undefined; }, [key]);
  const [send, setSend] = useState<Send>({ sending: false });
  const [pendings, setPendings] = useState<Record<string, Pending>>({});
  const attach = useAttachments();
  useEffect(() => { setSend({ sending: false }); attach.clear(); }, [key, attach.clear]);
  async function tell() {
    const raw = draft, text = raw.trim();
    if (send.sending || (!text && !attach.files.length)) return;
    const request = activeSend.current = Symbol();
    setSend(s => ({ ...s, sending: true, problem: undefined }));
    const refs: string[] = [];
    for (const file of attach.files) {
      const up = await uploadFile(key, file);
      if (activeSend.current !== request) return;
      if ('why' in up) { setSend({ sending: false, problem: `Could not attach ${file.name}. ${up.why}` }); return; }
      refs.push(up.ref);
    }
    const r = await act(isSlackThreadKey(key) ? 'discuss' : 'tell', { key, text, ...(refs.length && { refs }) });
    if (activeSend.current !== request) return;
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

export function ChatScreen({ side, manage, row, sidebar, asks, cards, notes, names, onOpen, onAnswered, onConnectors, runnerFix, hubOffline }: Props) {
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
  const [autoPanel, setAutoPanel] = useState(true);
  const [steps, setSteps] = useState<string>();
  const [detailsOpen, setDetailsOpen, hideDetails] = useDetailsOpen();
  const works = items.filter((i): i is Work => i.kind === 'work');
  const shownSteps = steps === 'all' ? works : works.filter(w => w.key === steps);
  const pending = sentPending && sentPending.session === state.log?.session && asked <= sentPending.askedAt ? sentPending : undefined;

  useEffect(() => { setSteps(undefined); setAutoPanel(true); }, [key]);

  const panelOpen = shownSteps.length > 0 || detailsOpen || (autoPanel && (row.kind === 'job' || row.kind === 'kagelet'));
  useStopKeys(working, stop);

  const waits = useWaits(sidebar, asks, cards, row, key, Boolean(pending), onOpen, onAnswered);
  const questions = waits.questions;
  const waitsNode = <Waits full={waits.full} pointers={waits.pointers} answered={Boolean(pending && questions.length)} done={waits.done} row={row} inboxState={waits.inboxState} onInbox={waits.inboxAct} onOpen={onOpen} onAnsweredCard={waits.advanceAfterCard} draft={draft} chatKey={key} onPick={text => { setDrafts(d => ({ ...d, [key]: text })); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()); }} />;
  const spend = useSpend();
  const troubleRows = sidebar.connectors.filter(c => c.meta === 'trouble');
  const waitedIds = new Set(waits.full.flatMap(w => { const t = w.row ?? w.need; return t ? [rowId(t)] : []; }));
  const busyRow = (r: SideRow) => r.mark === 'work' || r.mark === 'queued' || r.mark === 'held';
  const workingRows = [...sidebar.chats.flatMap(g => g.rows), ...sidebar.jobs, ...sidebar.kagelets].filter(r => busyRow(r) && !waitedIds.has(rowId(r)));
  const homeBefore = row.kind === 'main' ? (<>{waitsNode}<HomeSections troubleRows={troubleRows} workingRows={workingRows} spend={spend} onOpen={onOpen} onConnectors={onConnectors} /></>) : undefined;
  const after: ReactNode[] = row.kind === 'main' ? [] : [waitsNode];
  const [offline, troubleLine] = troubleOf(state.problem, send.problem, runnerFix, hubOffline);
  const { title, sub } = heading(row);
  const panel = shownSteps.length
    ? <StepsView works={shownSteps} onBack={() => { setSteps(undefined); setDetailsOpen(true); }} onClose={() => { setSteps(undefined); setDetailsOpen(false); }} />
    : <DetailsPanel row={{ ...row, key }} entries={entries} whole={state.log ? state.log.from === 0 : undefined} cards={cards} sidebar={sidebar} needs={asks} onOpen={onOpen} onSteps={() => setSteps('all')} onClose={() => setDetailsOpen(false)} />;
  const rowMenu = manage.menuFor(row, false);
  const more = rowMenu && <Menu items={rowMenu} trigger={<IconButton label="More"><Glyph name="dots" /></IconButton>} />;
  const toggle = <IconButton label={panelOpen ? 'Hide details' : 'Show details'} pressed={panelOpen} onClick={() => { if (panelOpen) { setAutoPanel(false); hideDetails(); setSteps(undefined); } else setDetailsOpen(true); }}><Glyph name="panel" /></IconButton>;
  return (
    <Shell
      side={side}
      title={title}
      identity={row.kind === 'main' ? <KageAvatar size={34} /> : rowTile(row)}
      sub={row.kind === 'needs' ? sub : undefined}
      tools={<>{more}{toggle}</>}
      composer={<>
        {troubleLine && <div className={styles.statusbar} role="alert">{troubleLine}</div>}
        <Composer value={draft} onChange={v => setDrafts(d => ({ ...d, [key]: v }))} onSend={() => void tell()} onStop={stop} attach={attach} working={working} busy={send.sending} hint={!offline && isSlackThreadKey(key) ? "Private chat with Kage" : undefined} placeholder={questions.length && !pending ? 'Answer Kage' : row.kind === 'main' ? 'Message Kage…' : 'Reply to Kage'} offline={offline} focusOn={key} />
      </>}
      panel={panel}
      panelOpen={panelOpen}
      onClosePanel={() => { if (shownSteps.length) setSteps(undefined); else { setAutoPanel(false); hideDetails(); } }}
    >
      <Body state={state} items={items} working={working} pending={pending} open={steps} onOpen={k => setSteps(s => (s === k ? undefined : k))} before={homeBefore} onContinue={detail => { setDrafts(d => ({ ...d, [key]: detail ? `Please continue. The last step failed: ${detail}` : 'Please continue from where you stopped.' })); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()); }} after={after} names={id => names[id]} waiting={waits.mine.length} seenAt={seenAt} seenKey={key} seenFloor={row.at ?? 0} runLabel={row.kind === 'job' || row.kind === 'kagelet' ? row.title : undefined} runKind={row.kind === 'job' || row.kind === 'kagelet' ? row.kind : undefined} quiet={row.kind === 'kagelet' || row.kind === 'job' ? `${row.title} has not run here yet.` : row.kind === 'main' ? 'No messages yet. Ask kage to do something.' : 'No messages yet.'} />
    </Shell>
  );
}
