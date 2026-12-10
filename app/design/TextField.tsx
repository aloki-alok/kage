import type { InputHTMLAttributes } from 'react';
import styles from './TextField.module.css';

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; bad?: boolean };

export function TextField({ label, bad, ...rest }: Props) {
  return <input {...rest} className={styles.field} aria-label={label} aria-invalid={bad || undefined} />;
}
