import type { ComponentProps, ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Label } from './Label.tsx';
import { Icon } from './Icon.tsx';
import { IconButton, Kbd } from './Button.tsx';
import styles from './Panel.module.css';

export function PanelHead({ title, aside, onClose, onBack }: { title: string; aside?: string; onClose: () => void; onBack?: () => void }) {
  return (
    <header className={styles.head}>
      {onBack && <IconButton label="Back to details" onClick={onBack}><Icon name="back" size={14} /></IconButton>}
      <h2 className={styles.title} title={title}>{title}</h2>
      {aside && <span className={styles.aside}>{aside}</span>}
      <span className={styles.close}><Kbd>esc</Kbd><IconButton label="Close details" onClick={onClose}><Icon name="close" size={14} /></IconButton></span>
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

export function PanelLine({ mark, children, took }: { mark: ComponentProps<typeof Mark>['kind']; children: ReactNode; took?: string }) {
  return (
    <div className={styles.line}>
      <Mark kind={mark} />
      <span className={styles.lineText}>{children}</span>
      {took && <span className={styles.took}>{took}</span>}
    </div>
  );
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
