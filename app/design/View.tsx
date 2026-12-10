import type { ReactNode } from 'react';
import { useSettled } from './useGuards.ts';
import styles from './View.module.css';

export function View({ leaving = false, children }: { leaving?: boolean; children: ReactNode }) {
  const settled = useSettled();
  return <div className={styles.view} data-leaving={leaving || undefined} data-settling={settled ? undefined : true} inert={leaving || !settled}>{children}</div>;
}
