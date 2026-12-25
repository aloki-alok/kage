import { useRef, type ReactNode, type Ref } from 'react';
import { Icon } from './Icon.tsx';
import { Popover } from './Popover.tsx';
import styles from './Form.module.css';

export function FormPage({ children }: { children: ReactNode }) {
  return <div className={styles.page}>{children}</div>;
}

type GroupProps = { title?: string; note?: ReactNode; landing?: boolean; groupRef?: Ref<HTMLDivElement>; children: ReactNode };

export function FormGroup({ title, note, landing = false, groupRef, children }: GroupProps) {
  return (
    <section className={styles.section}>
      {title && <h2 className={styles.title} {...(landing && { tabIndex: -1, 'data-landing': true })}>{title}</h2>}
      <div className={styles.group} ref={groupRef} {...(groupRef && { tabIndex: -1, role: 'group', 'aria-label': title })}>{children}</div>
      {note && <p className={styles.note}>{note}</p>}
    </section>
  );
}

function About({ label, children }: { label: string; children: ReactNode }) {
  const at = useRef<HTMLSpanElement>(null);
  return (
    <span className={styles.about} ref={at}>
      <Popover label={label} above={at} align="start" trigger={<button type="button" aria-label={`About ${label}`}><Icon name="info" size={16} /></button>}><p className={styles.aboutText}>{children}</p></Popover>
    </span>
  );
}

function NameWithAbout({ label, info }: { label: string; info: ReactNode }) {
  const lastWord = label.lastIndexOf(' ') + 1;
  return <b title={label}>{label.slice(0, lastWord)}<span className={styles.kept}>{label.slice(lastWord)}<About label={label}>{info}</About></span></b>;
}

export function FormRow({ label, info, description, lead, below, flush, tone, short, children }: { label: string; info?: ReactNode; short?: boolean; description?: ReactNode; lead?: ReactNode; below?: ReactNode; flush?: boolean; tone?: 'trouble'; children?: ReactNode }) {
  return (
    <div className={styles.row} data-tone={tone} data-short={short || undefined}>
      <div className={styles.left}>
        {lead}
        <span className={styles.text}>
          {info ? <NameWithAbout label={label} info={info} /> : <b title={label}>{label}</b>}
          {description && <span>{description}</span>}
        </span>
      </div>
      {children && <div className={styles.control}>{children}</div>}
      {below && <div className={styles.below} data-flush={flush}>{below}</div>}
    </div>
  );
}

export function FoldRow({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <details className={styles.fold}>
      <summary><b title={label}>{label}</b>{aside && <span>{aside}</span>}<Icon name="next" size={14} /></summary>
      {children}
    </details>
  );
}

export function MoreRow({ label, onSelect }: { label: string; onSelect: () => void }) {
  return <button type="button" className={`${styles.row} ${styles.nav} ${styles.more}`} onClick={onSelect}>{label}</button>;
}

export function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className={styles.row} data-info>
      <div className={styles.left}><span className={styles.text}><b>{label}</b></span></div>
      <div className={styles.control}>{value}</div>
    </div>
  );
}

export function NavRow({ lead, label, children, onSelect }: { lead: ReactNode; label: string; children?: ReactNode; onSelect: () => void }) {
  return (
    <button type="button" className={`${styles.row} ${styles.nav}`} onClick={onSelect}>
      <span className={styles.left}>{lead}<span className={styles.text}><b>{label}</b></span></span>
      <span className={styles.control}>{children}<Icon name="next" size={14} /></span>
    </button>
  );
}
