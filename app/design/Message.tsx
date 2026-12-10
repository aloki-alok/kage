import type { ReactNode } from 'react';
import { Cast } from './Cast.tsx';
import { KageAvatar } from './Avatar.tsx';
import styles from './Message.module.css';

export function Message({ name = 'kage', time, children }: { name?: string; time?: string; children: ReactNode }) {
  return (
    <div className={styles.message}>
      <KageAvatar size={30} />
      <div className={styles.body}>
        <div className={styles.who}>
          <span className={styles.name}><Cast text={name} size="message" /></span>
          {time && <time className={styles.time}>{time}</time>}
        </div>
        {children}
      </div>
    </div>
  );
}
