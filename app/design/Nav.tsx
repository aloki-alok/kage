import type { ComponentProps, ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Label, Count } from './Label.tsx';
import { Icon } from './Icon.tsx';
import { Kbd } from './Button.tsx';
import styles from './Nav.module.css';

type NavRowProps = {
  title: string;
  mark?: ComponentProps<typeof Mark>['kind'];
  meta?: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
};

export function NavRow({ title, mark = 'idle', meta, selected = false, onSelect }: NavRowProps) {
  return (
    <button type="button" className={styles.row} aria-current={selected || undefined} onClick={onSelect} title={title}>
      <Mark kind={mark} />
      <span className={styles.title}>{title}</span>
      {meta !== undefined && <span className={styles.meta}>{meta}</span>}
    </button>
  );
}

export function NavGroup({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className={styles.group} aria-label={title}>
      <div className={styles.head}><Label aside={count === undefined ? undefined : <Count n={count} />}>{title}</Label></div>
      {children}
    </section>
  );
}

export function SearchField({ onOpen }: { onOpen?: () => void }) {
  return (
    <button type="button" className={styles.search} onClick={onOpen}>
      <Icon name="search" size={14} />
      <span>Search</span>
      <span className={styles.key}><Kbd>⌘K</Kbd></span>
    </button>
  );
}
