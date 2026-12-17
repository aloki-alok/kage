import type { ReactNode } from 'react';
import { KageAvatar } from './Avatar.tsx';
import styles from './Message.module.css';

export function Message({ name = 'Kage', time, head = true, tight = false, children }: { name?: string; time?: string; head?: boolean; tight?: boolean; children: ReactNode }) {
  return (
    <div className={styles.message} data-tight={tight || undefined}>
      <div className={styles.body}>
        {(head || time) && (
          <div className={styles.who}>
            {head && <><KageAvatar size={34} /><span className={styles.name}>{name}</span></>}
            {time && <time className={styles.time}>{time}</time>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
