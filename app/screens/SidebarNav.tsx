import { NavGroup, NavRow, SearchField } from '../design/Nav.tsx';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import styles from './App.module.css';

type Pick = { selected?: string; onSelect?: (key: string) => void };

function Group({ title, rows, selected, onSelect }: { title: string; rows: SideRow[] } & Pick) {
  if (!rows.length) return null;
  return (
    <NavGroup title={title} count={rows.length}>
      {rows.map(row => <NavRow key={row.key} title={row.title} mark={row.mark} meta={row.meta} selected={row.key === selected} onSelect={onSelect && (() => onSelect(row.key))} />)}
    </NavGroup>
  );
}

export function SidebarNav({ sidebar, selected, onSelect }: { sidebar: Sidebar } & Pick) {
  const chats = new Set([sidebar.pinned.key, ...sidebar.chats.flatMap(g => g.rows.map(r => r.key))]);
  const openable = (key: string) => chats.has(key) && onSelect?.(key);
  return (
    <>
      <SearchField />
      <div className={styles.navGap} />
      <NavRow title={sidebar.pinned.title} mark={sidebar.pinned.mark} selected={sidebar.pinned.key === selected} onSelect={onSelect && (() => onSelect(sidebar.pinned.key))} />
      <div className={styles.navGap} />
      <Group title="Needs you" rows={sidebar.needs} selected={selected} onSelect={openable} />
      {sidebar.chats.map(group => <Group key={group.title} title={group.title} rows={group.rows} selected={selected} onSelect={onSelect} />)}
      <Group title="Jobs" rows={sidebar.jobs} />
      <Group title="Kagelets" rows={sidebar.kagelets} />
      <Group title="Connectors" rows={sidebar.connectors} />
    </>
  );
}
