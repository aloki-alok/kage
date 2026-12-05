import { useEffect, useState } from 'react';
import styles from './Tally.module.css';

const COUNT_MS = 700;

function useCountUp(value: number) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setShown(value);
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / COUNT_MS);
      setShown(value * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

type TallyProps = { value: number; label: string; format?: (n: number) => string; tone?: 'needs'; onOpen?: () => void; index?: number };

export function Tally({ value, label, format = n => String(Math.round(n)), tone, onOpen, index = 0 }: TallyProps) {
  const shown = useCountUp(value);
  const body = (
    <>
      <span className={styles.value} data-tone={tone}>{format(shown)}</span>
      <span className={styles.label}>{label}</span>
    </>
  );
  const style = { animationDelay: `${120 + index * 60}ms` };
  return onOpen
    ? <button type="button" className={styles.tally} style={style} onClick={onOpen}>{body}</button>
    : <div className={styles.tally} style={style}>{body}</div>;
}

export function Tallies({ children }: { children: React.ReactNode }) {
  return <div className={styles.tallies}>{children}</div>;
}
