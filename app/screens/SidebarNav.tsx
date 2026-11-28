import { NavGroup, NavRow, SearchField } from '../design/Nav.tsx';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import styles from './App.module.css';

function Rows({ rows }: { rows: SideRow[] }) {
  return <>{rows.map(row => <NavRow key={row.key} title={row.title} mark={row.mark} meta={row.meta} />)}</>;
}

function Group({ title, rows }: { title: string; rows: SideRow[] }) {
  if (!rows.length) return null;
  return <NavGroup title={title} count={rows.length}><Rows rows={rows} /></NavGroup>;
}

export function SidebarNav({ sidebar }: { sidebar: Sidebar }) {
  return (
    <>
      <SearchField />
      <div className={styles.navGap} />
      <Group title="Needs you" rows={sidebar.needs} />
      {sidebar.chats.map(group => <Group key={group.title} title={group.title} rows={group.rows} />)}
      <Group title="Jobs" rows={sidebar.jobs} />
      <Group title="Kagelets" rows={sidebar.kagelets} />
      <Group title="Connectors" rows={sidebar.connectors} />
    </>
  );
}
