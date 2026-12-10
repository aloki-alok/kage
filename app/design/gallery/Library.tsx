import { useState, type ReactNode } from 'react';
import { Glyph } from '../Glyph.tsx';
import { GLYPHS, type GlyphName } from '../glyphs.ts';
import { Mark, Spinner } from '../Mark.tsx';
import { Cast } from '../Cast.tsx';
import { Button, IconButton } from '../Button.tsx';
import { Menu, type MenuEntry } from '../Menu.tsx';
import { SidebarRow } from '../SidebarRow.tsx';
import { Select } from '../Select.tsx';
import { Segmented } from '../Segmented.tsx';
import { Switch } from '../Switch.tsx';
import { Stepper } from '../Stepper.tsx';
import { FormGroup, FormRow, InfoRow } from '../Form.tsx';
import { AttachmentChip } from '../AttachmentChip.tsx';
import { GlyphTile, KageAvatar, OwnerAvatar } from '../Avatar.tsx';
import { RunsStrip } from '../RunsStrip.tsx';
import { Trace } from '../Trace.tsx';
import { Tabs } from '../Tabs.tsx';
import { View } from '../View.tsx';
import { Toasts } from '../Overlays.tsx';
import { MAX_ATTACHMENTS, capAttachments } from '../guard.ts';
import { longTitle, manyChats } from './fixtures.ts';
import styles from './library.module.css';

const rowMenu: MenuEntry[] = [
  { label: 'Rename', onSelect: () => undefined },
  { label: 'Pin to the top', onSelect: () => undefined },
  { label: 'Mute', onSelect: () => undefined },
  { kind: 'separator' },
  { label: 'Archive', onSelect: () => undefined },
  { label: 'Delete', onSelect: () => undefined, disabled: true },
];

const radioMenu: MenuEntry[] = [
  { kind: 'label', text: 'Away status' },
  { label: 'Here', checked: true, onSelect: () => undefined },
  { label: 'Away', checked: false, onSelect: () => undefined },
  { kind: 'separator' },
  { label: 'Settings', shortcut: '⌘,', onSelect: () => undefined },
  { kind: 'note', text: 'A P0 still calls you while you are away.' },
];

function Block({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return <section className={styles.block} data-wide={wide || undefined}><h2>{title}</h2>{children}</section>;
}

function GlyphSet() {
  const names = [...Object.keys(GLYPHS), 'call'] as GlyphName[];
  return <div className={styles.glyphs}>{names.map(name => <span key={name} className={styles.glyph}><Glyph name={name} cell={3} /><small>{name}</small></span>)}</div>;
}

function Rows({ count }: { count: 0 | 1 | 500 }) {
  const [current, setCurrent] = useState(0);
  if (count === 0) return <p className={styles.none}>No chats yet. Press ⌘N to start one.</p>;
  const rows = count === 1 ? manyChats.slice(0, 1) : manyChats;
  return (
    <div className={styles.rows} data-count={count}>
      {rows.map((row, i) => <SidebarRow key={row.title} lead={<KageAvatar />} name={row.title} sub="Kage chat" meta={row.meta} current={i === current} menu={rowMenu} onSelect={() => setCurrent(i)} />)}
    </div>
  );
}

function Sidebar() {
  return (
    <div className={styles.rows}>
      <SidebarRow lead={<KageAvatar />} name="kage" sub="Fix ready for your review" current menu={rowMenu} onSelect={() => undefined} />
      <SidebarRow lead={<KageAvatar />} name="Stripe cleanup" sub="Waiting on your yes" meta={<Glyph name="needs" />} menu={rowMenu} onSelect={() => undefined} />
      <SidebarRow lead={<GlyphTile name="dm" />} name="Why do these bugs keep coming back?" sub="Slack DM" menu={rowMenu} onSelect={() => undefined} />
      <SidebarRow lead={<GlyphTile name="watch" />} name="Super GTM monitor" runs="oooxoooooxoooooo" meta={<Glyph name="needs" />} menu={rowMenu} onSelect={() => undefined} />
      <SidebarRow lead={<GlyphTile name="sched" />} name="X digest" runs="ooooooooooo....." paused meta={<Glyph name="pause" />} menu={rowMenu} onSelect={() => undefined} />
      <SidebarRow lead={<GlyphTile name="mail" />} name="Old mail watch" runs="oooooooooooooooo" archived menu={rowMenu} onSelect={() => undefined} />
      <SidebarRow lead={<KageAvatar />} name={longTitle} sub={longTitle} meta="2m" menu={rowMenu} onSelect={() => undefined} />
    </div>
  );
}

function Settings() {
  const [model, setModel] = useState('default');
  const [mode, setMode] = useState('teammates');
  const [on, setOn] = useState(true);
  const [sessions, setSessions] = useState(15);
  return (
    <>
      <FormGroup title="Sessions">
        <FormRow label="Model" description="Which model Kage uses for new chats."><Select label="Model" value={model} onChange={setModel} options={[{ value: 'default', label: 'Default' }, { value: 'fast', label: 'Fast and light' }]} /></FormRow>
        <FormRow label="Sandbox" description="Where shell commands may run."><Segmented label="Sandbox" value={mode} onChange={setMode} options={[{ value: 'off', label: 'Off' }, { value: 'teammates', label: 'Teammates' }, { value: 'all', label: 'Everyone' }]} /></FormRow>
        <FormRow label="Send usage data" description="Counts only. No message text."><Switch label="Send usage data" checked={on} onChange={setOn} /></FormRow>
        <FormRow label="Sessions at once" description="Tasks over the limit wait their turn."><Stepper label="sessions" value={sessions} onChange={setSessions} min={1} max={20} /></FormRow>
      </FormGroup>
      <FormGroup title="This Mac">
        <InfoRow label="Hub" value="Running" />
        <InfoRow label="Version" value="0.46.0" />
        <FormRow label={longTitle} description={longTitle}><Switch label="Long" checked={false} onChange={() => undefined} /></FormRow>
      </FormGroup>
      <FormGroup title="One row"><FormRow label="Only row" /></FormGroup>
    </>
  );
}

function Chips() {
  const [files, setFiles] = useState<string[]>(['plan.pdf', 'dials.csv']);
  const [note, setNote] = useState<string>();
  const add = () => { const next = capAttachments(files, Array.from({ length: 5 }, (_, i) => `file-${files.length + i + 1}.txt`)); setFiles(next.files); setNote(next.notice); };
  return (
    <>
      <div className={styles.line}><AttachmentChip name="dialer-dashboard.png" detail="212 KB" picture="/icon.png" onRemove={() => undefined} /><AttachmentChip name="tuesday-dials.csv" detail="4 KB" onRemove={() => undefined} /><AttachmentChip name={`${longTitle}.pdf`} detail="1.2 MB" onRemove={() => undefined} /></div>
      <div className={styles.line}>{files.map(f => <AttachmentChip key={f} name={f} onRemove={() => setFiles(files.filter(x => x !== f))} />)}</div>
      <div className={styles.line}><Button onClick={add}>Add 5 files</Button><span className={styles.muted}>{files.length} of {MAX_ATTACHMENTS}. {note}</span></div>
    </>
  );
}

function Once() {
  const [acts, setActs] = useState(0);
  const [done, setDone] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [toasts, setToasts] = useState<{ id: string; text: string }[]>([]);
  const [undone, setUndone] = useState(0);
  return (
    <>
      <div className={styles.line}><Button tone="primary" onClick={() => setActs(n => n + 1)}>Continue</Button><span className={styles.muted}>acted {acts} times. Click it fast.</span></div>
      <div className={styles.line}>
        <Button onClick={() => { setDone(true); setLeaving(true); setTimeout(() => { setLeaving(false); setDone(false); }, 1200); }}>Leave this view</Button>
        <View leaving={leaving}><Button disabled={done}>{leaving ? 'Leaving' : 'Inside the view'}</Button></View>
      </div>
      <div className={styles.line}>
        <Button onClick={() => setToasts([{ id: String(Date.now()), text: 'Archived Stripe cleanup.' }])}>Archive</Button>
        <span className={styles.muted}>Undo ran {undone} times.</span>
      </div>
      <Toasts items={toasts.map(t => ({ ...t, action: { label: 'Undo', onClick: () => setUndone(n => n + 1) } }))} onDismiss={id => setToasts(list => list.filter(t => t.id !== id))} />
    </>
  );
}

export function Library() {
  const [tab, setTab] = useState<'needs' | 'activity' | 'setup'>('needs');
  const [rows, setRows] = useState<0 | 1 | 500>(500);
  return (
    <main className={styles.page}>
      <Block title="Pixel glyphs" wide><GlyphSet /></Block>
      <Block title="Wordmark, marks, avatars">
        <div className={styles.line}><Cast text="kage" size="word" /><Cast text="ok" size="glyph" /><Spinner cell={3} /><Mark kind="needs" /><Mark kind="done" /><Mark kind="failed" /><Mark kind="work" /></div>
        <div className={styles.line}><KageAvatar size={44} /><KageAvatar /><OwnerAvatar name="Alok" color="#5b5349" /><OwnerAvatar name="Alok" color="#5b5349" away /><OwnerAvatar name={longTitle} /></div>
      </Block>
      <Block title="Runs strip and trace">
        <div className={styles.stack}><RunsStrip runs="oooxoooooxoooooo" /><RunsStrip runs="ooooooooooo....." /><RunsStrip runs="" /><RunsStrip runs="ooxooxooxooxooxooxooxoox" size="large" /></div>
        <Trace steps={['read 135 failed runs', 'found PR #2816, merged 7 Dec', '4 code nodes split end_time with int()']} />
        <Trace steps={['one step only']} />
        <Trace steps={[longTitle]} />
      </Block>
      <Block title="Sidebar rows">
        <Sidebar />
      </Block>
      <Block title="Sidebar list with 0, 1 and 500 rows">
        <Segmented label="Row count" value={String(rows)} onChange={v => setRows(Number(v) as 0 | 1 | 500)} options={[{ value: '0', label: '0 rows' }, { value: '1', label: '1 row' }, { value: '500', label: '500 rows' }]} />
        <Rows count={rows} />
      </Block>
      <Block title="Menu">
        <div className={styles.line}>
          <Menu items={radioMenu} align="start" trigger={<Button>Away status</Button>} />
          <Menu items={rowMenu} align="start" trigger={<IconButton label="More"><Glyph name="dots" /></IconButton>} />
        </div>
        <p className={styles.muted}>Opens from its trigger. Esc closes it and returns focus. Right-click a sidebar row to open its menu.</p>
      </Block>
      <Block title="Tabs">
        <Tabs label="Inbox" current={tab} onChange={id => setTab(id)} tabs={[{ id: 'needs', label: 'Needs you', count: 3 }, { id: 'activity', label: 'Activity' }, { id: 'setup', label: 'Setup', count: 20 }]} />
        <Tabs label="Long" current="a" onChange={() => undefined} tabs={[{ id: 'a', label: longTitle }, { id: 'b', label: 'Two' }]} />
      </Block>
      <Block title="Form group" wide><div className={styles.forms}><Settings /></div></Block>
      <Block title="Attachment chips"><Chips /></Block>
      <Block title="Act once, toast with Undo"><Once /></Block>
    </main>
  );
}
