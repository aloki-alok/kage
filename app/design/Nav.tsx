import { forwardRef, type ReactNode } from 'react';
import { Cast } from './Cast.tsx';
import { Glyph } from './Glyph.tsx';
import { Kbd } from './Button.tsx';
import styles from './Nav.module.css';

export function SideBrand({ name }: { name: string }) {
  return <Cast text={name} size="word" />;
}

export function NewChatButton({ name, pressed, onClick }: { name: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" className={styles.newChat} aria-pressed={pressed} onClick={onClick}>
      <Glyph name="plus" />
      <span className={styles.newText}>New chat with {name}</span>
      <Kbd>⌘N</Kbd>
    </button>
  );
}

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

export function SideLink({ label, current, onClick }: { label: string; current: boolean; onClick: () => void }) {
  return <button type="button" className={styles.link} aria-pressed={current} onClick={onClick}>{label}</button>;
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
