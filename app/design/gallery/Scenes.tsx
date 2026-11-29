import { useState, type ReactNode } from 'react';
import { Shell } from '../Shell.tsx';
import { NavGreeting, NavGroup, NavLink, NavRow, SearchField } from '../Nav.tsx';
import { Attachments, Bubble, Prose, CodeBlock, StepLine, ThreadBefore } from '../Chat.tsx';
import { AskCard, AnsweredAsk } from '../AskCard.tsx';
import { Composer } from '../Composer.tsx';
import { PanelHead, PanelBody, PanelSection, PanelLine, Receipt, PanelActions } from '../Panel.tsx';
import { Table, Meter, Histogram } from '../Data.tsx';
import { Party } from '../Party.tsx';
import { Button, IconButton } from '../Button.tsx';
import { Menu } from '../Overlays.tsx';
import { Icon } from '../Icon.tsx';
import { EmptyState, Skeleton, Banner } from '../Feedback.tsx';
import * as data from './fixtures.ts';
import styles from './gallery.module.css';

export type SceneName = 'needs' | 'done' | 'stress' | 'empty' | 'loading' | 'offline';

type Row = (typeof data.chats)[number];

const keepEmpty = (value: string) => value.length;

function Rows({ rows, selected }: { rows: Row[]; selected?: string }) {
  return <>{rows.map(row => <NavRow key={row.title} title={row.title} state={row.mark} meta={row.meta} selected={row.title === selected} />)}</>;
}

function Sidebar({ scene }: { scene: SceneName }) {
  const current = scene === 'stress' ? data.longTitle : data.chats[0]?.title;
  const hello = <NavGreeting greeting="Good afternoon" needs={scene === 'needs' ? 1 : scene === 'stress' ? 20 : 0} working={1} selected={false} onSelect={() => undefined} />;
  if (scene === 'loading') return <>{hello}<div className={styles.navSkeleton}><Skeleton lines={[40, 90, 70, 80, 35, 85, 60]} /></div></>;
  if (scene === 'empty') return hello;
  const chatRows = scene === 'done' ? data.chats.map(row => (row.mark === 'needs' ? { ...row, mark: 'done' as const, meta: 'now' } : row)) : data.chats;
  return (
    <>
      {scene === 'stress' && <SearchField value="" onChange={keepEmpty} />}
      {hello}
      {scene === 'needs' && <NavGroup title="Needs you" count={1} tone="needs"><NavRow title="Retry 1,204 calls?" meta="now" /></NavGroup>}
      {scene === 'stress' && <NavGroup title="Needs you" count={20} tone="needs"><NavRow title={data.longTitle} meta="now" selected /></NavGroup>}
      <NavGroup title="Today" count={scene === 'stress' ? 500 : chatRows.length}><Rows rows={scene === 'stress' ? data.manyChats : chatRows} selected={current} /></NavGroup>
      <NavGroup title="Jobs" count={data.jobs.length}><Rows rows={data.jobs} /></NavGroup>
      <NavGroup title="Kagelets" count={data.kagelets.length}><Rows rows={data.kagelets} /></NavGroup>
    </>
  );
}

function SideFoot({ offline }: { offline: boolean }) {
  return <><NavLink label="Automations" current={false} onClick={() => undefined} /><NavLink label="Connectors" current={false} onClick={() => undefined} /><span className={styles.footMeta}>{offline ? 'Hub not reachable' : '1 off'}</span></>;
}

function FoundPanel({ onClose }: { onClose: () => void }) {
  return (
    <>
      <PanelHead title="How I found it" aside="38s" onClose={onClose} />
      <PanelBody>
        <PanelSection title="Steps" aside="06">{data.steps.map(step => <PanelLine key={step.text} mark="done" took={step.took}>{step.text}</PanelLine>)}</PanelSection>
        <PanelSection title="Failed calls, Tuesday" aside="14:00 to 17:00"><Histogram values={data.failures} highlight={[2, 32]} axis={['14:00', '15:30', '17:00']} label="Failed calls per 5 minutes" /></PanelSection>
        <PanelSection title="By carrier" aside="03">
          <Table columns={[{ title: 'Carrier' }, { title: 'Failed', numeric: true }, { title: 'Rate', numeric: true }]} rows={[['Northwind', '1,204', '41%'], ['Bluepath', '12', '0.4%'], ['Tellus', '9', '0.3%']]} hot={0} />
        </PanelSection>
        <PanelSection title="Query" aside="ran 14:51">
          <CodeBlock code={data.query} />
          <PanelActions><Button>Run again</Button><Button tone="quiet">Copy</Button></PanelActions>
        </PanelSection>
      </PanelBody>
    </>
  );
}

function RetryPanel({ onClose }: { onClose: () => void }) {
  return (
    <>
      <PanelHead title="Retry on the backup carrier" aside="4m 12s" onClose={onClose} />
      <PanelBody>
        <PanelSection title="Calls" aside="1,204"><Meter parts={[{ label: 'rang', count: 1198 }, { label: 'wrong numbers', count: 6, quiet: true }, { label: 'left', count: 0 }]} /></PanelSection>
        <PanelSection title="Receipt" aside="14:52 to 14:56">
          <Receipt lines={[{ text: 'moved 1,204 calls to Bluepath' }, { text: 'dialed 20 at a time' }, { text: '1,198 rang', value: '99.5%' }, { text: '6 numbers are wrong', value: '4m 12s' }]} />
        </PanelSection>
        <PanelSection title="Wrong numbers" aside="06">
          <Table columns={[{ title: 'Number' }, { title: 'Why' }]} rows={data.wrongNumbers} />
          <PanelActions><Button>Save as CSV</Button><Button tone="quiet">Copy</Button></PanelActions>
        </PanelSection>
      </PanelBody>
    </>
  );
}

function Thread({ scene, onStep }: { scene: SceneName; onStep: () => void }) {
  const ask = <AskCard tag="Needs you" question="Retry 1,204 calls on the backup carrier?" why="About 4 minutes. Nobody gets called twice." waiting={scene === 'stress' ? 20 : 1} actions={<><Button>Not now</Button><Button tone="primary">Retry</Button></>} />;
  if (scene === 'loading') return <Skeleton lines={[55, 0, 95, 88, 92, 60, 0, 90, 70]} />;
  if (scene === 'empty') return <EmptyState glyph="hi" lead="Nothing yet" action={<Button tone="primary">Start a chat</Button>}>Ask Kage something here, or tag it in Slack. Every thread shows up on the left.</EmptyState>;
  return (
    <>
      {scene === 'offline' && <div className={styles.banner}><Banner onRetry={() => undefined}>Kage's hub is not running on this Mac. Your chats are saved.</Banner></div>}
      <ThreadBefore lines={[{ who: 'Dialer alerts', text: 'Dial success rate fell below 70% (P1)\n1 firing, 0 resolved' }, { who: 'Priya', text: 'Seeing the same on the Tuesday batch.' }]} />
      <Bubble>Dials dropped about 30% on Tuesday afternoon. Can you find out why?</Bubble>
      <Attachments files={[{ name: 'dialer-dashboard.png', picture: '/icon.png' }, { name: 'tuesday-dials.csv' }]} />
      <StepLine state="done" text="Read 4 log files and ran 2 queries" took="38s" open={scene !== 'done'} onOpen={onStep} />
      {scene === 'stress'
        ? <Prose>{data.longReply.map(text => <p key={text}>{text}</p>)}<CodeBlock code={data.wideCode} /></Prose>
        : <Prose><p>The drop came from one carrier. From 14:10 to 16:40, 1,204 calls failed before they rang. Every other carrier stayed normal, so this was not our code.</p><p>The failures stop the minute that carrier recovered. The query and the chart are on the right.</p></Prose>}
      {scene === 'done' ? <DoneTail onStep={onStep} /> : ask}
    </>
  );
}

function DoneTail({ onStep }: { onStep: () => void }) {
  return (
    <>
      <AnsweredAsk text="You said retry · 14:52" />
      <StepLine state="done" text="Retried 1,204 calls on the backup carrier" took="4m 12s" open onOpen={onStep} />
      <Attachments side="start" files={[{ name: 'wrong-numbers.csv' }]} />
      <Party word="done">1,198 people got their call today. <em>The 6 wrong numbers are on the right.</em></Party>
    </>
  );
}

const chatActions = [
  { label: 'Rename', onSelect: () => undefined },
  { label: 'Open in Slack', onSelect: () => undefined, shortcut: '⌘O' },
  { label: 'Archive', onSelect: () => undefined, shortcut: '⌘⌫' },
  { label: 'Share', onSelect: () => undefined, disabled: true },
];

function Tools({ panelOpen, onToggle, menuOpen }: { panelOpen: boolean; onToggle: () => void; menuOpen: boolean }) {
  return (
    <>
      <IconButton label="New chat"><Icon name="edit" /></IconButton>
      <Menu open={menuOpen || undefined} trigger={<IconButton label="Chat actions"><Icon name="more" /></IconButton>} items={chatActions} />
      <IconButton label={panelOpen ? 'Hide the work panel' : 'Show the work panel'} pressed={panelOpen} onClick={onToggle}><Icon name="panel" /></IconButton>
    </>
  );
}

export function Scene({ scene, panel, menuOpen }: { scene: SceneName; panel: boolean; menuOpen: boolean }) {
  const [panelOpen, setPanelOpen] = useState(panel && scene !== 'empty' && scene !== 'loading');
  const [draft, setDraft] = useState('');
  const close = () => setPanelOpen(false);
  const panels: Partial<Record<SceneName, ReactNode>> = { needs: <FoundPanel onClose={close} />, stress: <FoundPanel onClose={close} />, offline: <FoundPanel onClose={close} />, done: <RetryPanel onClose={close} /> };
  const title = scene === 'stress' ? data.longTitle : scene === 'empty' ? 'New chat' : scene === 'loading' ? '' : 'Why did dials drop on Tuesday?';
  return (
    <Shell
      side={{
        tools: <><IconButton label="Search ⌘K"><Icon name="search" /></IconButton><IconButton label="New chat ⌘N"><Icon name="plus" /></IconButton></>,
        body: <Sidebar scene={scene} />,
        foot: <SideFoot offline={scene === 'offline'} />,
      }}
      title={title}
      sub={scene === 'empty' || scene === 'loading' ? undefined : 'Slack · #ops'}
      tools={<Tools panelOpen={panelOpen} onToggle={() => setPanelOpen(open => !open)} menuOpen={menuOpen} />}
      composer={<Composer value={draft} onChange={setDraft} onSend={() => setDraft('')} onAttach={() => undefined} placeholder="Reply to Kage" offline={scene === 'offline' ? 'Kage is offline. Start the hub to reply.' : undefined} />}
      panel={panels[scene]}
      panelOpen={panelOpen}
      onClosePanel={close}
    >
      <Thread scene={scene} onStep={() => setPanelOpen(true)} />
    </Shell>
  );
}
