import { useEffect, useState, type ReactNode } from 'react';
import type { AppCard, ChatEntry } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { Markdown } from '../design/Chat.tsx';
import { PanelActions, PanelBody, PanelHead, PanelLine, PanelSection, Receipt } from '../design/Panel.tsx';
import { act, cardsIn } from '../hub-client/chat.ts';
import { chatOutcome, fetchKageletInfo, fetchSpend, type InfoRead, type KageletRun, type Spend } from '../hub-client/details.ts';
import { ageLabel, type JobInfo, type KageletBrief, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import styles from './Details.module.css';

const NEEDS_SHOWN = 6;
export const usd = (n: number) => `$${n.toFixed(2)}`;
const clock = (at: number, now: number) => {
  const d = new Date(at), time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
};

function Rows({ rows, onOpen, now }: { rows: SideRow[]; onOpen: (row: SideRow) => void; now?: number }) {
  return rows.map(row => (
    <button key={`${row.kind}:${row.key}`} type="button" className={styles.link} onClick={() => onOpen(row)}>
      <PanelLine mark={row.mark} took={now && row.info?.next ? clock(row.info.next, now) : row.meta}>{row.title}</PanelLine>
    </button>
  ));
}

function SpendLines({ spend }: { spend?: Spend }) {
  if (!spend) return null;
  const lines = [{ text: 'Today', value: usd(spend.today) }];
  if (spend.average !== undefined) lines.push({ text: '7-day average', value: usd(spend.average) });
  return <PanelSection title="Spend"><Receipt lines={lines} /></PanelSection>;
}

export function useSpend() {
  const [spend, setSpend] = useState<Spend>();
  useEffect(() => {
    const pull = () => void fetchSpend().then(setSpend);
    pull();
    const timer = setInterval(pull, 60_000);
    return () => clearInterval(timer);
  }, []);
  return spend;
}

function Today({ sidebar, cards, onOpen }: { sidebar: Sidebar; cards: AppCard[]; onOpen: (row: SideRow) => void }) {
  const spend = useSpend(), now = Date.now();
  const working = sidebar.chats.flatMap(g => g.rows).filter(r => r.mark === 'work');
  const soon = [...sidebar.jobs, ...sidebar.kagelets].filter(r => nextOf(r) < Infinity).sort((a, b) => nextOf(a) - nextOf(b)).slice(0, 4);
  const attention = sidebar.kagelets.filter(k => k.mark === 'needs' || k.mark === 'failed');
  const off = sidebar.connectors.filter(c => c.meta !== 'on');
  return (
    <>
      <PanelSection title="Needs you" aside={String(sidebar.needs.length + cards.length)}>
        {cards.length > 0 && <PanelLine mark="needs">{cards.length} to approve</PanelLine>}
        <Rows rows={sidebar.needs.slice(0, NEEDS_SHOWN)} onOpen={onOpen} />
        {sidebar.needs.length > NEEDS_SHOWN && <PanelLine mark="idle">{sidebar.needs.length - NEEDS_SHOWN} more in Needs you on the left</PanelLine>}
        {!cards.length && !sidebar.needs.length && <PanelLine mark="done">Nothing waiting</PanelLine>}
      </PanelSection>
      {working.length > 0 && <PanelSection title="Working now"><Rows rows={working} onOpen={onOpen} /></PanelSection>}
      {attention.length > 0 && <PanelSection title="Kagelets that need a look"><Rows rows={attention} onOpen={onOpen} /></PanelSection>}
      {soon.length > 0 && <PanelSection title="Coming up"><Rows rows={soon} onOpen={onOpen} now={now} /></PanelSection>}
      <SpendLines spend={spend} />
      {off.length > 0 && <PanelSection title="Connectors off">{off.map(c => <PanelLine key={c.key} mark="idle" took={c.meta}>{c.title}</PanelLine>)}</PanelSection>}
    </>
  );
}

const nextOf = (row: SideRow) => (row.info?.kind === 'kagelet' && row.info.state === 'paused' ? Infinity : row.info?.next ?? Infinity);
const baseOf = (key: string) => key.split('#')[0]!;

function ChatDetails({ row, entries, whole, cards, sidebar, onOpen, onSteps }: { row: SideRow; entries: readonly ChatEntry[]; whole?: boolean; cards: AppCard[]; sidebar: Sidebar; onOpen: (row: SideRow) => void; onSteps?: () => void }) {
  const o = chatOutcome(entries), mine = cardsIn(cards, row);
  const here = [...sidebar.kagelets, ...sidebar.jobs].filter(r => r.opens?.some(k => baseOf(k) === baseOf(row.key)));
  const did = [
    { text: 'Replies', value: String(o.replies) },
    ...o.files.length ? [{ text: 'Files changed', value: String(o.files.length) }] : [],
    ...o.scheduled ? [{ text: 'Automations set', value: String(o.scheduled) }] : [],
    ...o.failed ? [{ text: 'Steps that hit an error', value: String(o.failed) }] : [],
  ];
  return (
    <>
      {mine.length > 0 && <PanelSection title="Needs you"><PanelLine mark="needs">{mine.length} to approve</PanelLine></PanelSection>}
      <PanelSection title={whole === false ? 'What Kage did lately' : 'What Kage did'} aside={o.steps ? `${o.steps} steps` : undefined}>
        {o.steps || o.replies ? <Receipt lines={did} /> : <PanelLine mark="idle">Nothing yet</PanelLine>}
        {onSteps && o.steps > 0 && <PanelActions><Button size="small" onClick={onSteps}>Every step</Button></PanelActions>}
      </PanelSection>
      {o.links.length > 0 && <PanelSection title="Links" aside={o.moreLinks ? `${o.moreLinks} more in the chat` : undefined}>{o.links.map(l => <a key={l.href} className={styles.ext} href={l.href} target="_blank" rel="noreferrer">{l.label}</a>)}</PanelSection>}
      {o.files.length > 0 && <PanelSection title="Files changed">{o.files.map(f => <div key={f} className={styles.file} title={f}><b>{f.split('/').pop()}</b><span><bdi>{f.split('/').slice(0, -1).join('/')}</bdi></span></div>)}</PanelSection>}
      {here.length > 0 && <PanelSection title="Automations in this chat"><Rows rows={here} onOpen={onOpen} /></PanelSection>}
    </>
  );
}

function Control({ label, run }: { label: string; run: () => Promise<{ ok: boolean; why?: string }> }) {
  const [busy, setBusy] = useState(false), [why, setWhy] = useState<string>();
  const go = async () => { setBusy(true); setWhy(undefined); const r = await run(); setBusy(false); if (!r.ok) setWhy(r.why); };
  return <>{<Button size="small" busy={busy} onClick={() => void go()}>{label}</Button>}{why && <span className={styles.why}>{why}</span>}</>;
}

function JobDetails({ job }: { job: JobInfo }) {
  const now = Date.now();
  return (
    <>
      <PanelSection title="Schedule">
        <PanelLine mark={job.paused ? 'pause' : job.trigger ? 'watch' : 'sched'} took={job.next ? `next ${clock(job.next, now)}` : undefined}>{job.paused ? 'Paused' : job.when.replace(/, next .*$/, '')}</PanelLine>
        {job.trigger && <PanelLine mark="watch">{job.trigger}</PanelLine>}
        <PanelActions><Control label={job.paused ? 'Resume' : 'Pause'} run={() => act('job', { id: job.id, action: job.paused ? 'resume' : 'pause' })} /></PanelActions>
      </PanelSection>
      <PanelSection title="What it does"><p className={styles.text}>{job.prompt}</p></PanelSection>
      {job.blocked.length > 0 && <PanelSection title="Tools it cannot use">{job.blocked.map(t => <PanelLine key={t} mark="failed">{t}</PanelLine>)}</PanelSection>}
      <PanelSection title="Where"><Receipt lines={[{ text: 'Replies go to', value: job.place }, ...job.model ? [{ text: 'Model', value: job.model }] : []]} /></PanelSection>
    </>
  );
}

const RUN_MARK: Record<KageletRun['status'], 'done' | 'failed' | 'work' | 'pause'> = { ok: 'done', failed: 'failed', running: 'work', 'paused for cost': 'pause' };

function useKageletInfo(name: string) {
  const [read, setRead] = useState<InfoRead>();
  useEffect(() => { setRead(undefined); void fetchKageletInfo(name).then(setRead); }, [name]);
  return read;
}

function KageletDetails({ k }: { k: KageletBrief }) {
  const read = useKageletInfo(k.name), now = Date.now(), info = read?.kind === 'info' ? read.info : undefined;
  const paused = k.state === 'paused';
  return (
    <>
      <PanelSection title="State">
        <PanelLine mark={k.state === 'broken' ? 'failed' : paused ? 'pause' : 'sched'} took={k.next ? `next ${clock(k.next, now)}` : undefined}>{k.state === 'broken' ? `Broken: ${k.error ?? 'Kage cannot read its file'}` : paused ? 'Paused' : k.after ? `Runs after ${k.after}` : 'Runs on schedule'}</PanelLine>
        <PanelActions>
          {!paused && k.state !== 'broken' && <Control label="Run now" run={() => act('kagelet', { name: k.name, action: 'run' })} />}
          {k.state !== 'broken' && <Control label={paused ? 'Resume' : 'Pause'} run={() => act('kagelet', { name: k.name, action: paused ? 'resume' : 'pause' })} />}
        </PanelActions>
      </PanelSection>
      {(k.summary || k.needs) && <PanelSection title="Latest report">{k.summary && <p className={styles.text}>{k.summary}</p>}{k.needs && <PanelLine mark="needs">{k.needs}</PanelLine>}</PanelSection>}
      {info?.objective && <PanelSection title="Goal"><p className={styles.text}>{info.objective}</p></PanelSection>}
      <PanelSection title="Spend"><Receipt lines={[{ text: 'Today', value: usd(k.costToday) }, { text: '7-day average', value: usd(k.avg7) }]} /></PanelSection>
      {info && info.runs.length > 0 && <PanelSection title="Runs">{info.runs.map((r, i) => <PanelLine key={`${r.at}-${i}`} mark={RUN_MARK[r.status]} took={ageLabel(r.at, now)}>{r.report.split('\n')[0]}</PanelLine>)}</PanelSection>}
      {read?.kind === 'failed' && <PanelLine mark="failed">Could not load this kagelet's runs. {read.why}</PanelLine>}
      {k.tools.length > 0 && <PanelSection title="Tools"><div className={styles.chips}>{k.tools.map(t => <span key={t}>{t}</span>)}</div></PanelSection>}
      {info && <details className={styles.job}><summary>Instructions</summary><Markdown text={info.job} /></details>}
      {k.why && <PanelSection title="Why it exists"><p className={styles.text}>{k.why}</p></PanelSection>}
    </>
  );
}

const TITLES: Record<SideRow['kind'], string> = { main: 'Today', chat: 'This chat', needs: 'This chat', job: 'Job', kagelet: 'Kagelet', connector: 'Connector' };

export function DetailsPanel(p: { row: SideRow; entries: readonly ChatEntry[]; whole?: boolean; cards: AppCard[]; sidebar: Sidebar; onOpen: (row: SideRow) => void; onSteps?: () => void; onClose: () => void }) {
  const { row } = p;
  let body: ReactNode;
  if (row.kind === 'main') body = <Today sidebar={p.sidebar} cards={cardsIn(p.cards, row)} onOpen={p.onOpen} />;
  else if (row.info?.kind === 'kagelet') body = <KageletDetails k={row.info} />;
  else if (row.info?.kind === 'job') body = <JobDetails job={row.info} />;
  else body = <ChatDetails {...p} />;
  return (
    <>
      <PanelHead title={TITLES[row.kind]} onClose={p.onClose} />
      <PanelBody>{body}</PanelBody>
    </>
  );
}
