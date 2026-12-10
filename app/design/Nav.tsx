import { forwardRef, type ReactNode } from 'react';
import { Cast } from './Cast.tsx';
import { Glyph } from './Glyph.tsx';
import { Kbd } from './Button.tsx';
import styles from './Nav.module.css';

export function SideBrand({ name }: { name: string }) {
  return <Cast text={name} size="word" />;
}

export function SideMore({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className={styles.more} onClick={onClick}>{label}</button>;
}

export function SideStatus({ label, action, tone, onClick }: { label: string; action: string; tone: 'waiting' | 'trouble'; onClick: () => void }) {
  return (
    <button type="button" className={styles.status} data-tone={tone} onClick={onClick}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.statusText}>{label}</span>
      <span className={styles.statusGo}>{action}</span>
    </button>
  );
}

export function SideGroup({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className={styles.group} aria-label={title}>
      <h3 className={styles.head}>
        <span>{title}</span>
        {count !== undefined && <span className={styles.count}>{count}</span>}
      </h3>
      {children}
    </section>
  );
}

type SearchProps = { value: string; onChange: (value: string) => void; onClose?: () => void };

export const SearchField = forwardRef<HTMLInputElement, SearchProps>(function SearchField({ value, onChange, onClose }, ref) {
  return (
    <label className={styles.search}>
      <Glyph name="search" />
      <input
        ref={ref}
        className={styles.input}
        type="search"
        placeholder="Search"
        aria-label="Search chats and automations"
        value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          if (value) onChange('');
          else onClose?.();
        }}
      />
      {!value && <span className={styles.key}><Kbd>⌘K</Kbd></span>}
    </label>
  );
});
