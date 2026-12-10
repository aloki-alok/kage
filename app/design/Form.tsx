import type { ReactNode } from 'react';
import styles from './Form.module.css';

export function FormPage({ children }: { children: ReactNode }) {
  return <div className={styles.page}>{children}</div>;
}

type GroupProps = { title?: string; note?: ReactNode; more?: ReactNode; children: ReactNode };

export function FormGroup({ title, note, more, children }: GroupProps) {
  return (
    <section className={styles.section}>
      {title && <h2 className={styles.title}>{title}</h2>}
      <div className={styles.group}>{children}</div>
      {more && <div className={styles.group}>{more}</div>}
      {note && <p className={styles.note}>{note}</p>}
    </section>
  );
}

export function FormRow({ label, description, lead, below, tone, children }: { label: string; description?: ReactNode; lead?: ReactNode; below?: ReactNode; tone?: 'trouble'; children?: ReactNode }) {
  return (
    <div className={styles.row} data-tone={tone}>
      <div className={styles.left}>
        {lead}
        <span className={styles.text}>
          <b title={label}>{label}</b>
          {description && <span>{description}</span>}
        </span>
      </div>
      {children && <div className={styles.control}>{children}</div>}
      {below && <div className={styles.below}>{below}</div>}
    </div>
  );
}

export function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className={styles.row} data-info>
      <div className={styles.left}><span className={styles.text}><b>{label}</b></span></div>
      <div className={styles.control}>{value}</div>
    </div>
  );
}
