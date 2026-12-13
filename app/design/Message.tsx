import type { ReactNode } from 'react';
import { Cast } from './Cast.tsx';
import { KageAvatar } from './Avatar.tsx';
import styles from './Message.module.css';

export function Message({ name = 'kage', time, head = true, tight = false, children }: { name?: string; time?: string; head?: boolean; tight?: boolean; children: ReactNode }) {
  return (
    <div className={styles.message} data-tight={tight || undefined}>
      {head ? <KageAvatar size={30} /> : <span className={styles.spacer} aria-hidden="true" />}
      <div className={styles.body}>
        {(head || time) && (
          <div className={styles.who}>
            {head && <span className={styles.name}><Cast text={name} size="message" /></span>}
            {time && <time className={styles.time}>{time}</time>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
