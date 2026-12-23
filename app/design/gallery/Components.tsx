import { useState } from 'react';
import { Icon } from '../Icon.tsx';
import { Button, IconButton } from '../Button.tsx';
import { Badge } from '../Badge.tsx';
import { Input, Textarea } from '../Input.tsx';
import { Switch } from '../Switch.tsx';
import { Tabs } from '../Tabs.tsx';
import { Tooltip } from '../Tooltip.tsx';
import { Menu, type MenuEntry } from '../Menu.tsx';
import { Dialog, Sheet } from '../Dialog.tsx';
import { CommandList, type CommandItem } from '../Command.tsx';
import { Skeleton } from '../Feedback.tsx';
import { Toasts } from '../Overlays.tsx';
import { manyRows, title60 } from './fixtures.ts';
import { ChatParts } from './ChatParts.tsx';
import { FilesBlock } from './FilesBlock.tsx';
import { Block } from './Block.tsx';
import styles from './components.module.css';

const open = new URLSearchParams(location.search).get('open');
const none = () => undefined;
const menuItems: MenuEntry[] = [{ label: 'Rename', onSelect: none }, { label: 'Mark as unread', onSelect: none, shortcut: '⌘U' }, { kind: 'separator' }, { label: 'Archive', onSelect: none }, { label: 'Delete', onSelect: none, disabled: true }];
const commands: CommandItem[] = [
  ...manyRows.map(row => ({ id: row.id, group: 'Chats', label: row.title, hint: row.place, onSelect: none })),
  { id: 'new', group: 'Actions', label: 'New chat', shortcut: '⌘N', onSelect: none },
  { id: 'settings', group: 'Actions', label: 'Open settings', shortcut: '⌘,', onSelect: none },
];

function Buttons() {
  const tones = ['default', 'secondary', 'outline', 'ghost', 'destructive'] as const;
  return (
    <Block title="Button" wide>
      {tones.map(tone => (
        <div key={tone} className={styles.line}>
          <Button tone={tone}>{tone === 'destructive' ? 'Delete chat' : 'Send reply'}</Button>
          <Button tone={tone} size="sm">Small</Button>
          <Button tone={tone} size="icon" aria-label="Add">{tone === 'destructive' ? <Icon name="trash" size={16} /> : <Icon name="plus" size={16} />}</Button>
          <Button tone={tone} disabled>Disabled</Button>
          <Button tone={tone} busy>Sending</Button>
        </div>
      ))}
      <div className={styles.line}><IconButton label="More"><Icon name="dots" size={18} /></IconButton><IconButton label="Pressed" pressed><Icon name="dots" size={18} /></IconButton><IconButton label="Disabled" disabled><Icon name="dots" size={18} /></IconButton></div>
    </Block>
  );
}

function Fields() {
  const [on, setOn] = useState(true);
  return (
    <Block title="Input, Textarea, Switch">
      <Input label="Name Kage answers to" placeholder="kage" />
      <Input label="Slack channel" defaultValue="#support" note="Kage reads every new thread here." />
      <Input label="Webhook address" defaultValue="htp:/example" problem="This is not a web address. It starts with https://." />
      <Input label="Disabled" defaultValue="Set by your admin" disabled />
      <Textarea label="What Kage should know" placeholder="Our refunds go through Stripe, and finance signs off over $500." />
      <div className={styles.line}><Switch label="Sound for decisions" checked={on} onChange={setOn} /><span>Sound for decisions</span></div>
      <div className={styles.line}><Switch label="Sound for everything" checked={false} onChange={none} /><span>Sound for everything</span></div>
    </Block>
  );
}

function Marks() {
  const [tab, setTab] = useState('chats');
  return (
    <Block title="Badge, Tabs, Tooltip, Skeleton">
      <div className={styles.line}><Badge>Default</Badge><Badge tone="secondary">3 running</Badge><Badge tone="outline">Paused</Badge><Badge tone="needs">1 decision</Badge></div>
      <Tabs label="Settings sections" current={tab} onChange={setTab} tabs={[{ id: 'chats', label: 'Chats' }, { id: 'sound', label: 'Sound' }, { id: 'slack', label: 'Slack' }]} />
      <div className={styles.line}><Tooltip text={title60} open={open === 'tooltip' ? true : undefined}><Button tone="outline" size="sm">Hover for the full title</Button></Tooltip></div>
      <Skeleton lines={[70, 92, 56]} />
    </Block>
  );
}

function Overlays() {
  const [toasts, setToasts] = useState(open === 'toast' ? [{ id: 't1', text: 'Kage stopped the refund job.', action: { label: 'Undo', onClick: none } }] : []);
  return (
    <Block title="DropdownMenu, Dialog, Sheet, Toast">
      <div className={styles.line}>
        <Menu items={menuItems} {...(open === 'menu' && { open: true })} align="start" trigger={<Button tone="outline" size="sm">Open menu</Button>} />
        <Dialog {...(open === 'dialog' && { open: true })} trigger={<Button tone="outline" size="sm">Open dialog</Button>} title="Delete this chat?" description="The messages leave this Mac. Kage keeps what it learned." footer={<><Button tone="outline">Cancel</Button><Button tone="destructive">Delete chat</Button></>} />
        <Sheet {...(open === 'sheet' && { open: true })} trigger={<Button tone="outline" size="sm">Open sheet</Button>} title={title60} description="Chat on this Mac. Started Tuesday at 14:02."><p>Details for this chat: who started it, where it lives, what it cost.</p></Sheet>
        <Button tone="outline" size="sm" onClick={() => setToasts([{ id: String(Date.now()), text: 'Kage stopped the refund job.', action: { label: 'Undo', onClick: none } }])}>Show toast</Button>
      </div>
      <Toasts items={toasts} onDismiss={id => setToasts(t => t.filter(x => x.id !== id))} />
    </Block>
  );
}

function Commands() {
  return (
    <Block title="Command (⌘K): 202 items, loading, empty, failed" wide>
      <div className={styles.grid4}>
        <CommandList items={commands} />
        <CommandList items={[]} loading />
        <CommandList items={[]} />
        <CommandList items={[]} problem="Could not load your chats." onRetry={none} />
      </div>
    </Block>
  );
}

export function Components() {
  return (
    <div className={styles.page}>
      <Buttons />
      <Fields />
      <Marks />
      <Overlays />
      <Commands />
      <ChatParts />
      <FilesBlock />
    </div>
  );
}
