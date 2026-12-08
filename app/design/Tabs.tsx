import { useEffect, useRef, type KeyboardEvent } from 'react';
import styles from './Tabs.module.css';

type Tab<T extends string> = { id: T; label: string; count?: number };

export function Tabs<T extends string>({ label, tabs, current, onChange, focused = false }: { label: string; tabs: readonly Tab<T>[]; current: T; onChange: (id: T, byKeys: boolean) => void; focused?: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focused) list.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus(); }, [focused, current]);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const at = tabs.findIndex(t => t.id === current);
    const next = tabs[(at + step + tabs.length) % tabs.length];
    if (!next) return;
    onChange(next.id, true);
  };
  return (
    <div ref={list} role="tablist" aria-label={label} className={styles.tabs} onKeyDown={move}>
      {tabs.map(t => (
        <button key={t.id} type="button" role="tab" data-tab={t.id} aria-selected={t.id === current} tabIndex={t.id === current ? 0 : -1} className={styles.tab} onClick={() => onChange(t.id, false)}>
          {t.label}{t.count ? <span className={styles.count}>{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
