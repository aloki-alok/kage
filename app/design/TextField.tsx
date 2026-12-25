import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';
import styles from './TextField.module.css';

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; bad?: boolean; unit?: string | undefined };

export function TextField({ label, bad, unit, ...rest }: Props) {
  const field = <input {...rest} className={styles.field} aria-label={unit ? `${label}, ${unit}` : label} aria-invalid={bad || undefined} />;
  return unit ? <span className={styles.measured}>{field}<span aria-hidden="true">{unit}</span></span> : field;
}

export function TextArea({ label, bad, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; bad?: boolean }) {
  return <textarea {...rest} className={styles.field} data-multi aria-label={label} aria-invalid={bad || undefined} />;
}
