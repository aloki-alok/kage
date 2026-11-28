import { NavGroup, NavRow, SearchField } from '../design/Nav.tsx';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import styles from './App.module.css';

type Open = { selected?: string; onSelect?: (key: string) => void };
type Target = { chat: string } | { link: string } | undefined;

const targetOf = (row: SideRow, chats: Set<string>): Target => {
  const chat = row.opens?.find(key => chats.has(key));
  return chat ? { chat } : row.link ? { link: row.link } : undefined;
};

function Row({ row, chats, selected, onSelect }: { row: SideRow; chats: Set<string> } & Open) {
  const target = targetOf(row, chats);
  const go = !target || !onSelect ? undefined : 'chat' in target ? () => onSelect(target.chat) : () => window.open(target.link, '_blank', 'noopener');
  return <NavRow title={row.title} mark={row.mark} meta={row.meta} selected={!!target && 'chat' in target && target.chat === selected} onSelect={go} />;
}

function Group({ title, rows, chats, ...open }: { title: string; rows: SideRow[]; chats: Set<string> } & Open) {
  if (!rows.length) return null;
  return <NavGroup title={title} count={rows.length}>{rows.map(row => <Row key={row.key} row={row} chats={chats} {...open} />)}</NavGroup>;
}

export function SidebarNav({ sidebar, ...open }: { sidebar: Sidebar } & Open) {
  const chats = new Set([sidebar.pinned.key, ...sidebar.chats.flatMap(g => g.rows.map(r => r.key))]);
  return (
    <>
      <SearchField />
      <div className={styles.navGap} />
      <Row row={sidebar.pinned} chats={chats} {...open} />
      <div className={styles.navGap} />
      <Group title="Needs you" rows={sidebar.needs} chats={chats} {...open} />
      {sidebar.chats.map(group => <Group key={group.title} title={group.title} rows={group.rows} chats={chats} {...open} />)}
      <Group title="Jobs" rows={sidebar.jobs} chats={chats} {...open} />
      <Group title="Kagelets" rows={sidebar.kagelets} chats={chats} {...open} />
      <Group title="Connectors" rows={sidebar.connectors} chats={chats} {...open} />
    </>
  );
}
