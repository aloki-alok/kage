import { useRef, type KeyboardEvent } from 'react';
import { nextTab } from './tabs-math.ts';
import styles from './Segmented.module.css';

type Option<T extends string> = { value: T; label: string };

export function Segmented<T extends string>({ label, options, value, onChange, disabled }: { label: string; options: readonly Option<T>[]; value: T; onChange: (value: T) => void; disabled?: boolean }) {
  const group = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent) => {
    const at = nextTab(options.length, options.findIndex(o => o.value === value), event.key === 'ArrowDown' ? 'ArrowRight' : event.key === 'ArrowUp' ? 'ArrowLeft' : event.key);
    const next = options[at];
    if (!next || next.value === value) return;
    event.preventDefault();
    onChange(next.value);
    group.current?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} className={styles.seg} onKeyDown={move}>
      {options.map(o => (
        <button key={o.value} type="button" role="radio" data-value={o.value} aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} className={styles.option} disabled={disabled} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
