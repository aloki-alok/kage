import { KageAvatar, OwnerAvatar } from '../design/Avatar.tsx';
import { ChatList, type ListState } from '../design/ChatList.tsx';
import { HomeButton, OwnerRow } from '../design/ListRow.tsx';
import type { SideParts } from '../design/Shell.tsx';
import type { Edge } from '../design/Frame.tsx';
import type { Manage } from './useManage.ts';
import { oneList } from '../hub-client/one-list.ts';
import { rowId, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { readPref } from '../host/prefs.ts';
import { onMac, shortcutLabel } from '../host/keys.ts';

type SideProps = {
  sidebar: Sidebar; decisions: number; manage: Manage; complete: boolean; ownerName?: string | undefined; awayLabel?: string | undefined;
  selected?: string | undefined; onSelect: (row: SideRow) => void; onSearch: () => void; onNew: () => void; onSettings: () => void;
  hidden: boolean; onShow: () => void; onHide: () => void; edge: Edge;
};

const seenAt = (key: string) => { const seen = Number(readPref(`kage.seen.${key}`) ?? 0); return Number.isFinite(seen) ? seen : 0; };
const decisionLabel = (count: number) => (count === 1 ? '1 decision' : `${count} decisions`);

function SidebarBody({ sidebar, decisions, manage, complete, ownerName, awayLabel, selected, onSelect, onSearch, onNew, onSettings }: SideProps) {
  const list = oneList(sidebar, { decisions, now: Date.now(), seen: seenAt, ...(selected && { selected }) });
  const state: ListState = complete ? { kind: 'ready', rows: list.rows.map(r => ({ id: r.id, title: r.title, time: r.time, place: r.place, unread: r.unread, needs: r.needs })) } : { kind: 'loading' };
  const rowOf = (id: string) => list.rows.find(r => r.id === id)?.row;
  const home = <HomeButton mark={<KageAvatar size={20} />} name="Kage" count={decisions} countLabel={decisionLabel(decisions)} current={selected === rowId(sidebar.pinned)} onSelect={() => onSelect(sidebar.pinned)} />;
  return (
    <ChatList
      home={home} state={state} current={selected}
      empty="Nothing here yet. Chats, Slack threads and checks show up here as Kage works."
      renaming={list.rows.find(r => r.row.key === manage.renaming)?.id}
      onRename={(id, title) => { const row = rowOf(id); if (row) manage.rename(row, title); }}
      onSelect={id => { const row = rowOf(id); if (row) onSelect(row); }}
      onSearch={onSearch} searchKey={shortcutLabel('k', onMac(navigator))} onNewChat={onNew} onRetry={() => location.reload()}
      foot={<OwnerRow avatar={<OwnerAvatar name={ownerName ?? 'You'} size={28} />} name={ownerName ?? 'You'} note={awayLabel} onSettings={onSettings} />}
    />
  );
}

export function sideParts(props: SideProps): SideParts {
  return { hidden: props.hidden, onShow: props.onShow, onHide: props.onHide, edge: props.edge, body: <SidebarBody {...props} /> };
}
