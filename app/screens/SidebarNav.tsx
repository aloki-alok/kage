import { NavGroup, NavRow, SearchField } from '../design/Nav.tsx';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { isSlackThreadKey } from '../../src/core/app-contract.ts';
import styles from './App.module.css';

type Open = { selected?: string; onSelect?: (chat: SideRow) => void };
type Rows = { rows: SideRow[]; chats: Set<string>; answers?: boolean } & Open;

function Row({ row, chats, answers = false, selected, onSelect }: { row: SideRow } & Omit<Rows, 'rows'>) {
  const chat = row.opens?.find(key => chats.has(key)) ?? (answers ? row.opens?.find(isSlackThreadKey) : undefined);
  const go = chat && onSelect ? () => onSelect({ ...row, key: chat }) : undefined;
  return <NavRow title={row.title} mark={row.mark} meta={row.meta} selected={!!chat && chat === selected} onSelect={go} />;
}

function Group({ title, rows, ...rest }: { title: string } & Rows) {
  if (!rows.length) return null;
  return <NavGroup title={title} count={rows.length}>{rows.map(row => <Row key={row.key} row={row} {...rest} />)}</NavGroup>;
}

export function SidebarNav({ sidebar, ...open }: { sidebar: Sidebar } & Open) {
  const chats = new Set([sidebar.pinned.key, ...sidebar.chats.flatMap(g => g.rows.map(r => r.key))]);
  return (
    <>
      <SearchField />
      <div className={styles.navGap} />
      <Row row={sidebar.pinned} chats={chats} {...open} />
      <div className={styles.navGap} />
      <Group title="Needs you" rows={sidebar.needs} chats={chats} answers {...open} />
      {sidebar.chats.map(group => <Group key={group.title} title={group.title} rows={group.rows} chats={chats} {...open} />)}
      <Group title="Jobs" rows={sidebar.jobs} chats={chats} {...open} />
      <Group title="Kagelets" rows={sidebar.kagelets} chats={chats} {...open} />
      <Group title="Connectors" rows={sidebar.connectors} chats={chats} {...open} />
    </>
  );
}
