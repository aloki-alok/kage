import { forwardRef, type ComponentProps, type ReactNode } from 'react';
import type { Mark } from './Mark.tsx';
import { Cast } from './Cast.tsx';
import { Icon } from './Icon.tsx';
import { Kbd } from './Button.tsx';
import styles from './Nav.module.css';

type MarkKind = ComponentProps<typeof Mark>['kind'];

type NavRowProps = {
  title: string;
  sub?: string;
  state?: MarkKind;
  meta?: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
};

const SAID: Partial<Record<MarkKind, string>> = { needs: 'Needs you', work: 'Working', failed: 'Failed', pause: 'Paused', watch: 'Watching' };
const CHAR: Partial<Record<MarkKind, string>> = { needs: '!', failed: 'x', pause: '=', watch: 'o' };

export function NavRow({ title, sub, state, meta, selected = false, onSelect }: NavRowProps) {
  const said = state && SAID[state];
  return (
    <button type="button" className={styles.row} aria-current={selected || undefined} onClick={onSelect} title={sub ? `${title}\n${sub}` : title}>
      <span className={styles.char} data-state={said ? state : undefined} role={said ? 'img' : undefined} aria-label={said || undefined} aria-hidden={said ? undefined : true}>{(state && CHAR[state]) ?? (state === 'work' ? '' : '·')}</span>
      <span className={styles.title}>{title}</span>
      {meta ? <span className={styles.meta}>{meta}</span> : null}
    </button>
  );
}

type GreetingProps = { greeting: string; needs: number; working: number; selected: boolean; onSelect: () => void };

export function NavGreeting({ greeting, needs, working, selected, onSelect }: GreetingProps) {
  const waits = needs ? `${needs} need${needs === 1 ? 's' : ''} you` : '';
  const busy = working ? `${working} working` : '';
  return (
    <button type="button" className={styles.hello} aria-current={selected || undefined} onClick={onSelect} aria-label={['Open the Kage chat', waits, busy].filter(Boolean).join('. ')}>
      <span className={styles.word}><Cast text="kage" size="hello" /></span>
      <span className={styles.greeting}>{greeting}</span>
      {(waits || busy) && (
        <span className={styles.status} aria-live="polite">
          {waits && <span className={styles.waits}>{waits}</span>}
          {waits && busy && ' · '}
          {busy}
        </span>
      )}
    </button>
  );
}

export function NavMore({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className={styles.more} onClick={onClick}>{label}</button>;
}

export function NavGroup({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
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

export function NavLink({ label, current, onClick }: { label: string; current: boolean; onClick: () => void }) {
  return <button type="button" className={styles.link} aria-pressed={current} onClick={onClick}>{label}</button>;
}

type SearchProps = { value: string; onChange: (value: string) => void; onClose?: () => void };

export const SearchField = forwardRef<HTMLInputElement, SearchProps>(function SearchField({ value, onChange, onClose }, ref) {
  return (
    <label className={styles.search}>
      <Icon name="search" size={14} />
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
