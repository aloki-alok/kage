import type { ReactNode } from 'react';
import { KageAvatar } from '../design/Avatar.tsx';
import { ChatList, type ListState } from '../design/ChatList.tsx';
import { HomeTile, OwnerRow } from '../design/ListRow.tsx';
import type { SideParts } from '../design/Shell.tsx';
import type { Edge } from '../design/Frame.tsx';
import { oneList } from '../hub-client/one-list.ts';
import { chatKeyOf, rowId, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { useUnsent } from './app-outbox.ts';
import { AwaySummary } from './AwaySummary.tsx';
import { accentOf, chatIcon } from './chat-look.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { onMac, shortcutLabel } from '../host/keys.ts';

type SideProps = {
  leaving: ReadonlySet<string>; sidebar: Sidebar; decisions: number; complete: boolean; ownerName?: string | undefined; name: string; mark?: string | undefined; awayLabel?: string | undefined;
  selected?: string | undefined; nudge?: ReactNode; onPhone?: (() => void) | undefined; onSelect: (row: SideRow) => void; onSearch: () => void; onNew: () => void; onTalk?: () => void; onSettings: () => void;
  hidden: boolean; onShow: () => void; onHide: () => void; edge: Edge;
};

export type ListProps = Omit<SideProps, 'hidden' | 'onShow' | 'onHide' | 'edge' | 'onSettings' | 'ownerName' | 'awayLabel' | 'onTalk'>;

const FIRST_OPENED = 'kage.first-opened';
function firstOpened() {
  const kept = readPref(FIRST_OPENED);
  if (kept) return kept;
  const now = String(Date.now());
  writePref(FIRST_OPENED, now);
  return now;
}

export const seenAt = (key: string) => { const seen = Number(readPref(`kage.seen.${key}`) ?? firstOpened()); return Number.isFinite(seen) ? seen : 0; };
const decisionLabel = (count: number) => (count === 1 ? '1 decision' : `${count} decisions`);

function SidebarBody({ leaving, sidebar, decisions, complete, ownerName, name, mark, awayLabel, selected, onSelect, onSearch, onNew, onTalk, onSettings, nudge, onPhone, title }: ListProps & Partial<SideProps> & { title?: string }) {
  const keyOf = (row: SideRow) => chatKeyOf(row, sidebar.known);
  const unsent = useUnsent();
  const list = oneList(sidebar, { decisions, now: Date.now(), seen: seenAt, ...(selected && { selected }), phone: Boolean(title) });
  const state: ListState = complete ? { kind: 'ready', rows: list.rows.filter(r => !leaving.has(r.row.key)).map(r => ({ id: r.id, title: r.title, time: r.time, place: r.place, icon: chatIcon(r.row, keyOf(r.row)), accent: accentOf(keyOf(r.row)), unread: r.unread, needs: r.needs, working: r.working, pinned: r.pinned, unsent: unsent(keyOf(r.row)) })) } : { kind: 'loading' };
  const rowOf = (id: string) => list.rows.find(r => r.id === id)?.row;
  const home = <HomeTile mark={<KageAvatar size={48} radius={12} />} name={name} word={mark ?? name} accent={accentOf(sidebar.pinned.key)} count={decisions} countLabel={decisionLabel(decisions)} current={selected === rowId(sidebar.pinned)} onSelect={() => onSelect(sidebar.pinned)} />;
  return (
    <ChatList
      head={complete && !title && <AwaySummary sidebar={sidebar} decisions={decisions} seen={seenAt} onSelect={onSelect} />}
      {...(title ? { title } : { home, foot: <>{nudge}<OwnerRow name={ownerName ?? 'You'} note={awayLabel} onSettings={onSettings ?? (() => undefined)} onPhone={onPhone} /></> })} state={state} current={selected}
      empty={title ? 'Chats, threads and checks show up here.' : `Nothing here yet. Chats, threads and checks show up here as ${name} works.`}
      onSelect={id => { const row = rowOf(id); if (row) onSelect(row); }}
      onSearch={onSearch} searchKey={shortcutLabel('k', onMac(navigator))} onNewChat={onNew} onTalk={onTalk} onRetry={() => location.reload()}
    />
  );
}

export function sideParts(props: SideProps): SideParts {
  return { hidden: props.hidden, onShow: props.onShow, onHide: props.onHide, edge: props.edge, body: <SidebarBody {...props} /> };
}

export function ChatListPage(props: ListProps) {
  return <SidebarBody {...props} title="Chats" />;
}
