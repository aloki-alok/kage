import type { ReactNode } from 'react';
import { throughDoor } from '../hub-client/door.ts';
import styles from './App.module.css';

export function ComputerOnly({ children }: { children: ReactNode }) {
  if (!throughDoor) return children;
  return (
    <>
      <p className={styles.computerOnly}>Change this on your computer.</p>
      <fieldset disabled className={styles.locked}>{children}</fieldset>
    </>
  );
}
