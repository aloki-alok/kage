import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../design/Icon.tsx';
import styles from './PhoneSetup.module.css';

const OUT_MS = 120;
type Shown = { id: string; node: ReactNode };

export function Stage({ id, children }: { id: string; children: ReactNode }) {
  const last = useRef<Shown>({ id, node: children });
  const first = useRef(id);
  const box = useRef<HTMLDivElement>(null);
  const [out, setOut] = useState<Shown>();
  useEffect(() => {
    if (last.current.id !== id) {
      setOut(last.current);
      first.current = '';
      const to = box.current?.querySelector<HTMLElement>('[data-first-focus]');
      to?.focus({ preventScroll: true });
    }
    last.current = { id, node: children };
  });
  useEffect(() => {
    if (!out) return;
    const timer = setTimeout(() => setOut(undefined), OUT_MS);
    return () => clearTimeout(timer);
  }, [out]);
  return (
    <div className={styles.stage}>
      {out && out.id !== id && <div key={`out-${out.id}`} className={styles.out} inert>{out.node}</div>}
      <div key={id} ref={box} className={first.current === id ? styles.still : styles.in}>{children}</div>
    </div>
  );
}

export function Hint({ id, hint }: { id: string; hint?: { afterMs: number; text: string } | undefined }) {
  const [due, setDue] = useState<string>();
  const wait = hint?.afterMs;
  useEffect(() => {
    if (wait === undefined) return;
    const timer = setTimeout(() => setDue(id), wait);
    return () => clearTimeout(timer);
  }, [id, wait]);
  return (
    <div className={styles.hintSlot} role="status">
      {hint && due === id && <p className={styles.hint}><b>Taking a while?</b> {hint.text}</p>}
    </div>
  );
}

export function Tick() {
  return <span className={styles.tick} aria-hidden="true"><Icon name="done" size={28} /></span>;
}
