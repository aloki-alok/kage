import { useEffect, useRef } from 'react';
import styles from './TalkWave.module.css';

const EVERY_MS = 70;

export function TalkWave({ level, count = 22 }: { level: () => number; count?: number }) {
  const bars = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const heights = Array.from({ length: count }, () => 0);
    const timer = setInterval(() => {
      heights.shift();
      heights.push(Math.min(1, level()));
      heights.forEach((h, i) => (bars.current?.children[i] as HTMLElement | undefined)?.style.setProperty('--h', h.toFixed(2)));
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [level, count]);
  return <span ref={bars} className={styles.wave} aria-hidden>{Array.from({ length: count }, (_, i) => <i key={i} />)}</span>;
}
