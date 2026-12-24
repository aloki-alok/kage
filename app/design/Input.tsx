import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import styles from './Input.module.css';

type FieldBits = { label: string; problem?: string; note?: string };

function Field({ id, label, problem, note, children }: FieldBits & { id: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>{label}</label>
      {children}
      {problem ? <p id={`${id}-note`} className={styles.problem} role="alert">{problem}</p> : note && <p id={`${id}-note`} className={styles.note}>{note}</p>}
    </div>
  );
}

export function Input({ label, problem, note, ...rest }: FieldBits & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return <Field id={id} label={label} problem={problem} note={note}><input id={id} className={styles.input} aria-invalid={problem ? true : undefined} aria-describedby={problem || note ? `${id}-note` : undefined} {...rest} /></Field>;
}

export function Textarea({ label, problem, note, ...rest }: FieldBits & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return <Field id={id} label={label} problem={problem} note={note}><textarea id={id} className={styles.input} data-multi aria-invalid={problem ? true : undefined} aria-describedby={problem || note ? `${id}-note` : undefined} {...rest} /></Field>;
}
