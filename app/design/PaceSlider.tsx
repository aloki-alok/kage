import type { CSSProperties } from 'react';
import styles from './PaceSlider.module.css';

type PaceSliderProps = { value: number; min: number; max: number; step: number; onChange: (value: number) => void; label: string };

export function PaceSlider({ value, min, max, step, onChange, label }: PaceSliderProps) {
  const shown = `${value.toFixed(1)}x`;
  return (
    <span className={styles.pace}>
      <input type="range" className={styles.range} aria-label={label} aria-valuetext={shown} min={min} max={max} step={step} value={value} style={{ '--at': (value - min) / (max - min) } as CSSProperties} onChange={e => onChange(e.target.valueAsNumber)} />
      <output className={styles.value}>{shown}</output>
    </span>
  );
}
