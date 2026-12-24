import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';
import styles from './TextField.module.css';

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; bad?: boolean };

export function TextField({ label, bad, ...rest }: Props) {
  return <input {...rest} className={styles.field} aria-label={label} aria-invalid={bad || undefined} />;
}

export function TextArea({ label, bad, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; bad?: boolean }) {
  return <textarea {...rest} className={styles.field} data-multi aria-label={label} aria-invalid={bad || undefined} />;
}
