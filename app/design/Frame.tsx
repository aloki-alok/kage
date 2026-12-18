import type { ReactNode } from 'react';
import { useDrawerSwipe } from './useDrawerSwipe.ts';
import styles from './Frame.module.css';

type FrameProps = { side: ReactNode; children: ReactNode; sideOpen?: boolean; onSideClose?: () => void };

export function Frame({ side, children, sideOpen, onSideClose }: FrameProps) {
  const swipe = useDrawerSwipe(sideOpen ? onSideClose : undefined);
  const dragging = swipe.shift !== undefined;
  return (
    <div className={styles.frame} data-side={sideOpen === undefined ? undefined : sideOpen ? 'open' : 'closed'}>
      <div ref={swipe.ref} className={styles.side} data-dragging={dragging || undefined} style={dragging ? { transform: `translateX(${swipe.shift}px)` } : undefined}>{side}</div>
      {onSideClose && <button type="button" className={styles.backdrop} aria-label="Close the sidebar" tabIndex={-1} onClick={onSideClose} />}
      <main className={styles.main}>{children}</main>
    </div>
  );
}

