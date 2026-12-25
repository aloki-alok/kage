import { useState } from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './Button.tsx';
import styles from './Away.module.css';

export type AwayLine = { id: string; title: string; state: 'Done' | 'Failed' };

type Props = { lines: readonly AwayLine[]; needs?: { label: string; onOpen: () => void } | undefined; onOpen: (id: string) => void; onDismiss: () => void };

const SHOWN = 4;

export function Away({ lines, needs, onOpen, onDismiss }: Props) {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, SHOWN);
  return (
    <section className={styles.away} aria-labelledby="away-title">
      <div className={styles.head}>
        <h2 className={styles.title} id="away-title">While you were away</h2>
        <IconButton label="Dismiss" onClick={onDismiss}><Icon name="close" size={14} /></IconButton>
      </div>
      <ul className={styles.lines}>
        {shown.map(line => (
          <li key={line.id}>
            <button type="button" className={styles.line} title={line.title} onClick={() => onOpen(line.id)}>
              <span className={styles.name}>{line.title}</span>
              <span className={styles.state} data-failed={line.state === 'Failed' || undefined}>{line.state}</span>
            </button>
          </li>
        ))}
      </ul>
      {lines.length > shown.length && <button type="button" className={styles.line} onClick={() => setAll(true)}><span className={styles.more}>{`Show ${lines.length - shown.length} more`}</span></button>}
      {needs && <button type="button" className={styles.line} onClick={needs.onOpen}><span className={styles.needs}>{needs.label}</span></button>}
    </section>
  );
}
