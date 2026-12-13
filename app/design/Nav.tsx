import { forwardRef, type KeyboardEvent, type ReactNode } from 'react';
import { Glyph } from './Glyph.tsx';
import { Kbd } from './Button.tsx';
import styles from './Nav.module.css';

export function SideMore({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className={styles.more} onClick={onClick}>{label}</button>;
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

type SearchProps = { value: string; onChange: (value: string) => void; onClose?: () => void; onListKey?: (event: KeyboardEvent<HTMLInputElement>) => void };

export const SearchField = forwardRef<HTMLInputElement, SearchProps>(function SearchField({ value, onChange, onClose, onListKey }, ref) {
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
          onListKey?.(event);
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
