import { KageAvatar } from '../design/Avatar.tsx';
import { ChatList, type ListState } from '../design/ChatList.tsx';
import { HomeTile, OwnerRow } from '../design/ListRow.tsx';
import type { SideParts } from '../design/Shell.tsx';
import type { Edge } from '../design/Frame.tsx';
import type { Manage } from './useManage.ts';
import { oneList } from '../hub-client/one-list.ts';
import { chatKeyOf, rowId, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { accentOf, chatIcon } from './chat-look.ts';
import { readPref } from '../host/prefs.ts';
import { onMac, shortcutLabel } from '../host/keys.ts';

type SideProps = {
  sidebar: Sidebar; decisions: number; manage: Manage; complete: boolean; ownerName?: string | undefined; awayLabel?: string | undefined;
  selected?: string | undefined; onSelect: (row: SideRow) => void; onSearch: () => void; onNew: () => void; onTalk?: () => void; onSettings: () => void;
  hidden: boolean; onShow: () => void; onHide: () => void; edge: Edge;
};

const seenAt = (key: string) => { const seen = Number(readPref(`kage.seen.${key}`) ?? 0); return Number.isFinite(seen) ? seen : 0; };
const decisionLabel = (count: number) => (count === 1 ? '1 decision' : `${count} decisions`);

function SidebarBody({ sidebar, decisions, manage, complete, ownerName, awayLabel, selected, onSelect, onSearch, onNew, onTalk, onSettings }: SideProps) {
  const keyOf = (row: SideRow) => chatKeyOf(row, sidebar.known);
  const list = oneList(sidebar, { decisions, now: Date.now(), seen: seenAt, ...(selected && { selected }) });
  const state: ListState = complete ? { kind: 'ready', rows: list.rows.map(r => ({ id: r.id, title: r.title, time: r.time, place: r.place, icon: chatIcon(r.row, keyOf(r.row)), accent: accentOf(keyOf(r.row)), unread: r.unread, needs: r.needs, working: r.working })) } : { kind: 'loading' };
  const rowOf = (id: string) => list.rows.find(r => r.id === id)?.row;
  const home = <HomeTile mark={<KageAvatar size={48} radius={12} />} name="Kage" word="kage" accent={accentOf(sidebar.pinned.key)} count={decisions} countLabel={decisionLabel(decisions)} current={selected === rowId(sidebar.pinned)} onSelect={() => onSelect(sidebar.pinned)} />;
  return (
    <ChatList
      home={home} state={state} current={selected}
      empty="Nothing here yet. Chats, Slack threads and checks show up here as Kage works."
      renaming={list.rows.find(r => r.row.key === manage.renaming)?.id}
      onRename={(id, title) => { const row = rowOf(id); if (row) manage.rename(row, title); }}
      onSelect={id => { const row = rowOf(id); if (row) onSelect(row); }}
      onSearch={onSearch} searchKey={shortcutLabel('k', onMac(navigator))} onNewChat={onNew} onTalk={onTalk} onRetry={() => location.reload()}
      foot={<OwnerRow name={ownerName ?? 'You'} note={awayLabel} onSettings={onSettings} />}
    />
  );
}

export function sideParts(props: SideProps): SideParts {
  return { hidden: props.hidden, onShow: props.onShow, onHide: props.onHide, edge: props.edge, body: <SidebarBody {...props} /> };
}
