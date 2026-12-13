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
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
      <input
        ref={ref}
        className={styles.input}
        type="search"
        placeholder="Filter threads"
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
      {value ? <button type="button" className={styles.clear} aria-label="Clear search" onClick={event => { onChange(''); event.currentTarget.closest('label')?.querySelector('input')?.focus(); }}><Glyph name="close" cell={1} /></button> : <span className={styles.key}><Kbd>⌘K</Kbd></span>}
    </label>
  );
});
