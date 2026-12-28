import { throughDoor } from '../hub-client/door.ts';
import { followUp } from '../hub-client/threads.ts';
import { NextCheck } from './NextCheck.tsx';
import { logoFor } from '../design/logos.ts';
import { useEffect, useState, type ReactNode } from 'react';
import { useName } from '../design/named.ts';
import { cadence, type AppCard, type ChatEntry } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { Markdown } from '../design/Chat.tsx';
import { PanelActions, PanelBody, PanelLine, PanelSection, Receipt } from '../design/Panel.tsx';
import { act, cardsIn } from '../hub-client/chat.ts';
import { chatOutcome, fetchKageletInfo, fetchSpend, libraryOf, type InfoRead, type KageletRun, type LibraryRow, type Spend } from '../hub-client/details.ts';
import { Lightbox } from '../design/Overlays.tsx';
import { IconTile } from '../design/Avatar.tsx';
import type { IconName } from '../design/icons.ts';
import { ageLabel } from '../hub-client/age-label.ts';
import { waitsOf, type JobInfo, type KageletBrief, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { Handled } from './Handled.tsx';
import styles from './Details.module.css';

const NEEDS_SHOWN = 6;
export const usd = (n: number) => `$${n.toFixed(2)}`;
const clock = (at: number, now: number) => {
  const d = new Date(at), time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
};

function Rows({ rows, onOpen }: { rows: SideRow[]; onOpen: (row: SideRow) => void }) {
  return rows.map(row => (
    <PanelLine key={`${row.kind}:${row.key}`} mark={row.mark} logo={logoFor(row.connector ?? '')} took={row.meta} onSelect={() => onOpen(row)}>{row.title}</PanelLine>
  ));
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

function Inbox({ sidebar, needs, cards, onOpen }: { sidebar: Sidebar; needs: readonly SideRow[]; cards: AppCard[]; onOpen: (row: SideRow) => void }) {
  const waits = waitsOf(sidebar, needs, cards);
  const { upcoming, working, attention } = followUp(sidebar, waits, Date.now());
  const spend = useSpend();
  const pausedRows = [...sidebar.kagelets, ...sidebar.jobs].filter(r => r.mark === 'pause');
  if (!upcoming && !waits.length && !attention.length && !working.length && !pausedRows.length && !sidebar.handled.length && !spend) return <p className={styles.text}>Nothing needs you right now.</p>;
  return (
    <>
      {waits.length + attention.length > 0 && <PanelSection title="Needs you" aside={String(waits.length + attention.length)}>
        {waits.slice(0, NEEDS_SHOWN).map(w => (
          <PanelLine key={w.id} mark="needs" logo={logoFor((w.row ?? w.need)?.connector ?? '')} took={w.at ? ageLabel(w.at, Date.now()) : undefined} onSelect={() => { const target = w.row ?? w.need; if (target) onOpen(target); }}>
            {w.headline}{w.place ? ` · ${w.place}` : ''}
          </PanelLine>
        ))}
        <Rows rows={attention} onOpen={onOpen} />
        {waits.length > NEEDS_SHOWN && <PanelLine mark="idle">{waits.length - NEEDS_SHOWN} more in your chats on the left</PanelLine>}
      </PanelSection>}
      <Handled rows={sidebar.handled} />
      {upcoming?.info?.next && <NextCheck at={upcoming.info.next} title={upcoming.title} open={() => onOpen(upcoming)} />}
      {working.length > 0 && <PanelSection title="Working now"><Rows rows={working} onOpen={onOpen} /></PanelSection>}
      {pausedRows.length > 0 && <details className={styles.fold}><summary>Paused ({pausedRows.length})</summary><Rows rows={pausedRows} onOpen={onOpen} /></details>}
      {spend && <details className={styles.fold}><summary>Spend</summary><Receipt lines={[{ text: 'Today', value: usd(spend.today) }, { text: 'Turns today', value: String(spend.turns) }, ...(spend.average !== undefined ? [{ text: 'Average per turn', value: usd(spend.average) }] : [])]} /></details>}
    </>
  );
}

const baseOf = (key: string) => key.split('#')[0]!;

function libTime(at: number, now: number): string {
  const d = new Date(at);
  if (d.toDateString() === new Date(now).toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return at >= now - 7 * 24 * 3600_000 ? d.toLocaleDateString([], { weekday: 'short' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

const CODE_EXT = /^(ts|tsx|js|jsx|json|yml|yaml|toml|sh|py|rb|go|rs|css|html)$/;

function fileIcon(name: string): IconName {
  return CODE_EXT.test(name.split('.').at(-1)?.toLowerCase() ?? '') ? 'code' : 'file';
}

function LibraryRowView({ row, now }: { row: LibraryRow; now: number }) {
  const src = row.ref ? `/api/file?ref=${encodeURIComponent(row.ref)}` : undefined;
  const inner = (
    <>
      {row.picture && src ? <img className={styles.libThumb} src={src} alt="" /> : <IconTile name={fileIcon(row.name)} size={28} />}
      <span className={styles.libName}>{row.name}{row.sub && <span className={styles.libSub}><bdi>{row.sub}</bdi></span>}</span>
      <span className={styles.libTime}>{libTime(row.at, now)}</span>
    </>
  );
  return row.picture && src
    ? <Lightbox src={src} name={row.name}><button type="button" className={styles.libRow}>{inner}</button></Lightbox>
    : <div className={styles.libRow}>{inner}</div>;
}

function LibrarySection({ entries }: { entries: readonly ChatEntry[] }) {
  const [query, setQuery] = useState('');
  const now = Date.now();
  const all = libraryOf(entries, now);
  if (!all.length) return null;
  const groups = all.map(g => ({ label: g.label, rows: g.rows.filter(r => r.name.toLowerCase().includes(query.trim().toLowerCase())) })).filter(g => g.rows.length);
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  return (
    <PanelSection title="Files and pictures" aside={total ? String(total) : undefined}>
      <input className={styles.libSearch} type="search" value={query} placeholder="Search files in this chat" aria-label="Search files in this chat" onChange={event => setQuery(event.target.value)} />
      {total ? groups.map(g => (
        <div key={g.label}>
          <div className={styles.libGroup}>{g.label}</div>
          {g.rows.map(r => <LibraryRowView key={r.key} row={r} now={now} />)}
        </div>
      )) : <p className={styles.libEmpty}>Nothing matches that name.</p>}
    </PanelSection>
  );
}

function ChatDetails({ row, entries, whole, sidebar, onOpen, onSteps }: { row: SideRow; entries: readonly ChatEntry[]; whole?: boolean; cards: AppCard[]; sidebar: Sidebar; onOpen: (row: SideRow) => void; onSteps?: () => void }) {
  const name = useName();
  const o = chatOutcome(entries);
  const slackEntry = entries.find((e): e is Extract<ChatEntry, { kind: 'asked' }> => e.kind === 'asked' && e.where?.link !== undefined);
  const slackLink = slackEntry?.where?.link;
  const here = [...sidebar.kagelets, ...sidebar.jobs].filter(r => r.opens?.some(k => baseOf(k) === baseOf(row.key)));
  const did = [
    ...o.steps ? [{ text: o.steps === 1 ? 'Step' : 'Steps', value: String(o.steps) }] : [],
    ...o.files.length ? [{ text: 'Files changed', value: String(o.files.length) }] : [],
    ...o.scheduled ? [{ text: 'Automations set', value: String(o.scheduled) }] : [],
    ...o.failed ? [{ text: 'Steps that hit an error', value: String(o.failed) }] : [],
  ];
  const about = [
    ...(row.place ? [{ text: 'Place', value: row.place }] : []),
    ...(row.at ? [{ text: 'Last active', value: ageLabel(row.at, Date.now()) }] : []),
    ...(row.preview ? [{ text: 'Latest', value: row.preview }] : []),
  ];
  return (
    <>
      {about.length > 0 && <PanelSection title="About"><Receipt lines={about} /></PanelSection>}
      <PanelSection title={whole === false ? `What ${name} did lately` : `What ${name} did`}>
        {whole === undefined ? <PanelLine mark="work">Loading this chat…</PanelLine> : did.length ? <Receipt lines={did} /> : <PanelLine mark="idle">Nothing yet</PanelLine>}
        {onSteps && o.steps > 0 && <PanelActions><Button size="small" onClick={onSteps}>Every step</Button></PanelActions>}
      </PanelSection>
      {(slackLink || o.links.length > 0) && <PanelSection title="Links" aside={o.moreLinks ? `${o.moreLinks} more in the chat` : undefined}>{slackLink && <a className={styles.ext} href={slackLink} target="_blank" rel="noreferrer">Open in Slack</a>}{o.links.map(l => <a key={l.href} className={styles.ext} href={l.href} target="_blank" rel="noreferrer">{l.label}</a>)}</PanelSection>}
      <LibrarySection entries={entries} />
      {here.length > 0 && <PanelSection title="Automations in this chat"><Rows rows={here} onOpen={onOpen} /></PanelSection>}
    </>
  );
}

function Control({ label, run, done }: { label: string; done?: string; run: () => Promise<{ ok: boolean; why?: string }> }) {
  const [busy, setBusy] = useState(false), [why, setWhy] = useState<string>(), [ran, setRan] = useState(false);
  const go = async () => { setBusy(true); setWhy(undefined); setRan(false); const r = await run(); setBusy(false); if (r.ok) setRan(true); else setWhy(r.why); };
  return <>{<Button size="small" busy={busy} onClick={() => void go()}>{label}</Button>}{why && <span className={styles.why} role="alert">{why}</span>}{ran && done && <span role="status">{done}</span>}</>;
}

function JobDetails({ job }: { job: JobInfo }) {
  const now = Date.now();
  return (
    <>
      {!job.paused && job.next && job.next > now && <NextCheck at={job.next} />}
      <PanelSection title="Schedule">
        <PanelLine mark={job.paused ? 'pause' : job.trigger ? 'watch' : 'sched'} took={job.next ? `next ${clock(job.next, now)}` : undefined}>{job.paused ? 'Paused' : job.when.replace(/, next .*$/, '')}</PanelLine>
        {job.trigger && <PanelLine mark="watch">{job.trigger}</PanelLine>}
        <PanelActions>{!job.paused && !throughDoor && <Control label="Run now" done="Started" run={() => act('job', { id: job.id, action: 'run' })} />}<Control label={job.paused ? 'Resume' : 'Pause'} run={() => act('job', { id: job.id, action: job.paused ? 'resume' : 'pause' })} /></PanelActions>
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
        {(k.cron || k.after) && <PanelLine mark="sched">{k.after ? `Runs after ${k.after}` : `Runs ${cadence(k.cron ?? '')}`}</PanelLine>}
        <PanelActions>
          {!paused && k.state !== 'broken' && !throughDoor && <Control label="Run now" done="Started" run={() => act('kagelet', { name: k.name, action: 'run' })} />}
          {k.state !== 'broken' && <Control label={paused ? 'Resume' : 'Pause'} run={() => act('kagelet', { name: k.name, action: paused ? 'resume' : 'pause' })} />}
        </PanelActions>
      </PanelSection>
      {(k.summary || k.needs) && <PanelSection title="Latest report">{k.summary && <p className={styles.text}>{k.summary}</p>}{k.needs && <PanelLine mark="needs">{k.needs}</PanelLine>}</PanelSection>}
      {info?.objective && <PanelSection title="Goal"><p className={styles.text}>{info.objective}</p></PanelSection>}
      <details className={styles.fold}><summary>Spend</summary><Receipt lines={[{ text: 'Today', value: usd(k.costToday) }, { text: '7-day average', value: usd(k.avg7) }, ...(k.model ? [{ text: 'Model', value: k.model }] : [])]} /></details>
      {!read && <PanelLine mark="work">Loading runs…</PanelLine>}
      {info && info.runs.length > 0 && <PanelSection title="Runs">{info.runs.map((r, i) => <PanelLine key={`${r.at}-${i}`} mark={RUN_MARK[r.status]} took={ageLabel(r.at, now)}>{r.report.split('\n')[0]}</PanelLine>)}</PanelSection>}
      {read?.kind === 'failed' && <PanelLine mark="failed">Could not load this kagelet's runs. {read.why}</PanelLine>}
      {k.tools.length > 0 && <PanelSection title="Tools"><div className={styles.chips}>{k.tools.map(t => <code key={t}>{t}</code>)}</div></PanelSection>}
      {info && <details className={styles.job}><summary>Instructions</summary><Markdown text={info.job} /></details>}
      {k.why && <PanelSection title="Why it exists"><p className={styles.text}>{k.why}</p></PanelSection>}
    </>
  );
}

const TITLES: Record<SideRow['kind'], string> = { main: 'Follow-up', chat: 'This chat', needs: 'This chat', job: 'Follow-up', kagelet: 'Kagelet', connector: 'Connector' };

export function DetailsBody(p: { row: SideRow; entries: readonly ChatEntry[]; whole?: boolean | undefined; cards: AppCard[]; sidebar: Sidebar; needs?: readonly SideRow[]; onOpen: (row: SideRow) => void; onSteps?: () => void }) {
  const { row } = p;
  let body: ReactNode;
  if (row.kind === 'main') body = <Inbox sidebar={p.sidebar} needs={p.needs ?? []} cards={cardsIn(p.cards, row)} onOpen={p.onOpen} />;
  else if (row.info?.kind === 'kagelet') body = <KageletDetails k={row.info} />;
  else if (row.info?.kind === 'job') body = <JobDetails job={row.info} />;
  else body = <ChatDetails {...p} />;
  return <PanelBody>{body}</PanelBody>;
}

export const detailsTitle = (row: SideRow) => TITLES[row.kind];
