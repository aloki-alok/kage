import { unlessBusy } from './guard.ts';
import styles from './Switch.module.css';

export function Switch({ checked, onChange, label, busy = false }: { checked: boolean; onChange: (checked: boolean) => void; label: string; busy?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} aria-disabled={busy || undefined} aria-busy={busy || undefined} className={styles.switch} onClick={unlessBusy(busy, () => onChange(!checked))}>
      <i />
    </button>
  );
}
