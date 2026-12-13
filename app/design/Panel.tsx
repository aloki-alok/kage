import { useRef, type ComponentProps, type ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Label } from './Label.tsx';
import { Glyph } from './Glyph.tsx';
import { IconButton, Kbd } from './Button.tsx';
import styles from './Panel.module.css';

export function PanelHead({ title, aside, onClose, onBack }: { title: string; aside?: string; onClose: () => void; onBack?: () => void }) {
  const head = useRef<HTMLElement>(null);
  const back = () => { onBack?.(); requestAnimationFrame(() => head.current?.querySelector<HTMLElement>('[data-panel-close]')?.focus()); };
  return (
    <header ref={head} className={styles.head}>
      {onBack && <IconButton label="Back to details" onClick={back}><Glyph name="back" /></IconButton>}
      <h2 className={styles.title} title={title}>{title}</h2>
      {aside && <span className={styles.aside}>{aside}</span>}
      <span className={styles.close}><Kbd>esc</Kbd><IconButton label="Close details" data-panel-close={true} onClick={onClose}><Glyph name="close" /></IconButton></span>
    </header>
  );
}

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
