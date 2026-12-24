import { useEffect, useRef } from 'react';
import { throwable } from './throwable.ts';
import styles from './landing.module.css';

const REST = 22, NEAR = 36, SKY = 48, REACH = 180;

function play(title: HTMLElement) {
  const letters = [...title.querySelectorAll<HTMLElement>('[data-letters]')];
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => undefined;
  const pieces = letters.map((el, i) => ({ el, ...throwable(el, { rest: REST, from: SKY, wait: 200 + i * 16, home: true }) }));
  const near = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    for (const piece of pieces) {
      const r = piece.el.getBoundingClientRect(), away = Math.hypot(event.clientX - r.left - r.width / 2, event.clientY - r.top - r.height / 2);
      piece.raise(REST + (NEAR - REST) * Math.max(0, 1 - away / REACH));
    }
  };
  const ready = setTimeout(() => addEventListener('pointermove', near, { passive: true }), 1100);
  return () => {
    clearTimeout(ready);
    removeEventListener('pointermove', near);
    pieces.forEach(piece => piece.stop());
  };
}

export function PlayfulTitle({ children }: { children: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => (title.current ? play(title.current) : undefined), []);
  return (
    <h1 ref={title} className={styles.headline}>
      <span className={styles.spoken}>{children}</span>
      <span aria-hidden="true">{children.split(' ').map((word, i) => <span key={i}><span className={styles.letters}>{[...word].map((letter, n) => <span key={n} data-letters data-cast={REST}>{letter}</span>)}</span>{' '}</span>)}</span>
    </h1>
  );
}
