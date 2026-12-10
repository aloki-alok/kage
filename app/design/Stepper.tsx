import styles from './Stepper.module.css';

type StepperProps = { value: number; onChange: (value: number) => void; min?: number; max?: number; label: string };

export function Stepper({ value, onChange, min = 0, max = 999, label }: StepperProps) {
  const set = (next: number) => { if (next >= min && next <= max && next !== value) onChange(next); };
  return (
    <span className={styles.step} role="group" aria-label={label}>
      <button type="button" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => set(value - 1)}>−</button>
      <output className={styles.num} aria-live="polite">{value}</output>
      <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => set(value + 1)}>+</button>
    </span>
  );
}
