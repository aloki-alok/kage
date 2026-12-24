import { type ComponentProps, type ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Label } from './Label.tsx';
import styles from './Panel.module.css';

export function PanelBody({ children }: { children: ReactNode }) {
  return <div className={styles.body}>{children}</div>;
}

export function PanelSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}><Label as="h4" aside={aside}>{title}</Label></div>
      {children}
    </section>
  );
}

type LineProps = { mark: ComponentProps<typeof Mark>['kind'] | 'queued' | 'held'; logo?: string | undefined; children: ReactNode; took?: string; onSelect?: () => void };

export function PanelLine({ mark, logo, children, took, onSelect }: LineProps) {
  const inside = (
    <>
      {logo ? <span className={styles.logo}><img src={logo} alt="" /></span> : <Mark kind={mark === 'queued' || mark === 'held' ? 'work' : mark} />}
      <span className={styles.lineText}>{children}</span>
      {took && <span className={styles.took}>{took}</span>}
    </>
  );
  return onSelect
    ? <button type="button" className={`${styles.line} ${styles.pick}`} onClick={onSelect}>{inside}</button>
    : <div className={styles.line}>{inside}</div>;
}

export function Receipt({ lines }: { lines: { text: string; value?: string }[] }) {
  return (
    <div className={styles.receipt}>
      {lines.map((line, i) => <div key={i} className={styles.receiptLine}><span>{line.text}</span>{line.value && <b>{line.value}</b>}</div>)}
    </div>
  );
}

export function PanelActions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}
