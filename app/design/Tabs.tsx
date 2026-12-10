import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { indicatorShift, nextTab } from './tabs-math.ts';
import styles from './Tabs.module.css';

type Tab<T extends string> = { id: T; label: string; count?: number };

type TabsProps<T extends string> = { fill?: boolean; label: string; tabs: readonly Tab<T>[]; current: T; onChange: (id: T, byKeys: boolean) => void; focused?: boolean };

export function Tabs<T extends string>({ label, tabs, current, onChange, focused = false, fill = false }: TabsProps<T>) {
  const list = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const index = tabs.findIndex(t => t.id === current);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || placed.current) return;
    el.dataset.instant = '';
    void el.offsetWidth;
    delete el.dataset.instant;
    placed.current = true;
  }, []);
  useLayoutEffect(() => { if (focused) list.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus(); }, [focused, current]);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = nextTab(tabs.length, index, event.key);
    const next = tabs[at];
    if (!next || at === index) return;
    event.preventDefault();
    onChange(next.id, true);
  };
  return (
    <div ref={list} role="tablist" aria-label={label} className={styles.tabs} data-fill={fill || undefined} style={{ '--n': tabs.length } as CSSProperties} onKeyDown={move} data-instant="">
      <span className={styles.indicator} style={{ transform: indicatorShift(index) }} aria-hidden />
      {tabs.map(t => (
        <button key={t.id} type="button" role="tab" data-tab={t.id} aria-selected={t.id === current} tabIndex={t.id === current ? 0 : -1} className={styles.tab} onClick={() => onChange(t.id, false)}>
          <span className={styles.label}>{t.label}</span>{t.count ? <span className={styles.count}>{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
