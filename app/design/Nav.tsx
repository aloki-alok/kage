import { forwardRef, type ComponentProps, type ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Cast } from './Cast.tsx';
import { Label, Count } from './Label.tsx';
import { Icon } from './Icon.tsx';
import { Kbd } from './Button.tsx';
import styles from './Nav.module.css';

type NavRowProps = {
  title: string;
  sub?: string;
  mark?: ComponentProps<typeof Mark>['kind'];
  meta?: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
};

const SAID: Partial<Record<NonNullable<NavRowProps['mark']>, string>> = { needs: 'Needs you', work: 'Working', failed: 'Failed', pause: 'Paused', watch: 'Watching' };

export function NavRow({ title, sub, mark = 'idle', meta, selected = false, onSelect }: NavRowProps) {
  return (
    <button type="button" className={styles.row} data-two={sub ? true : undefined} aria-current={selected || undefined} onClick={onSelect} title={sub ? `${title}\n${sub}` : title}>
      <Mark kind={mark} label={SAID[mark]} />
      <span className={styles.lines}>
        <span className={styles.line}>
          <span className={styles.title}>{title}</span>
          {meta ? <span className={styles.meta}>{meta}</span> : null}
        </span>
        {sub && <span className={styles.sub}>{sub}</span>}
      </span>
    </button>
  );
}

export function NavHome({ status, working, urgent, selected, onSelect }: { status: string; working: boolean; urgent: boolean; selected: boolean; onSelect: () => void }) {
  return (
    <button type="button" className={styles.home} aria-current={selected || undefined} onClick={onSelect}>
      <span className={styles.tile} aria-hidden><Cast text="k" size="glyph" /></span>
      <span className={styles.lines}>
        <span className={styles.homeTitle}>Kage</span>
        <span className={styles.homeStatus} data-urgent={urgent || undefined} aria-live="polite">{working && <Mark kind="work" />}{status}</span>
      </span>
    </button>
  );
}

export function NavTabs<T extends string>({ tabs, value, onChange }: { tabs: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className={styles.tabs} role="tablist" onKeyDown={event => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const at = tabs.findIndex(t => t.id === value), next = tabs[(at + step + tabs.length) % tabs.length]!;
      onChange(next.id);
      event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus();
    }}>
      {tabs.map(t => (
        <button key={t.id} type="button" role="tab" data-tab={t.id} aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1} className={styles.tab} onClick={() => onChange(t.id)}>{t.label}</button>
      ))}
    </div>
  );
}

export function NavMore({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className={styles.more} onClick={onClick}>{label}</button>;
}

export function NavGroup({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className={styles.group} aria-label={title}>
      <div className={styles.head}><Label aside={count === undefined ? undefined : <Count n={count} />}>{title}</Label></div>
      {children}
    </section>
  );
}

type SearchProps = { value: string; onChange: (value: string) => void };

export const SearchField = forwardRef<HTMLInputElement, SearchProps>(function SearchField({ value, onChange }, ref) {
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
        onKeyDown={event => { if (event.key === 'Escape' && value) { event.preventDefault(); onChange(''); } }}
      />
      {!value && <span className={styles.key}><Kbd>⌘K</Kbd></span>}
    </label>
  );
});
