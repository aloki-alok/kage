import { Glyph } from './Glyph.tsx';
import styles from './Select.module.css';

type Option<T extends string> = { value: T; label: string };

export function Select<T extends string>({ value, onChange, options, label }: { value: T; onChange: (value: T) => void; options: readonly Option<T>[]; label: string }) {
  return (
    <span className={styles.wrap}>
      <select className={styles.select} aria-label={label} value={value} onChange={event => onChange(event.target.value as T)}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <Glyph name="updown" />
    </span>
  );
}
