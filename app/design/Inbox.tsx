import type { ReactNode } from 'react';
import { Tabs } from './Tabs.tsx';
import styles from './Inbox.module.css';

type Tab<T extends string> = { id: T; label: string; count?: number };

type InboxProps<T extends string> = { tabs: readonly Tab<T>[]; current: T; onChange: (id: T) => void; children: ReactNode };

export function Inbox<T extends string>({ tabs, current, onChange, children }: InboxProps<T>) {
  return (
    <section className={styles.inbox} aria-label="Inbox">
      <h2 className={styles.title}>Inbox</h2>
      <Tabs fill label="Inbox" tabs={tabs} current={current} onChange={id => onChange(id)} />
      <div className={styles.pane} role="tabpanel" key={current}>{children}</div>
    </section>
  );
}

export function InboxEmpty({ children }: { children: ReactNode }) {
  return <p className={styles.empty}>{children}</p>;
}
