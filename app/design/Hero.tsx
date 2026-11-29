import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Cast } from './Cast.tsx';
import { scatter, type Piece } from './Party.tsx';
import styles from './Hero.module.css';

type Flight = Piece & { dx: number; dy: number; delay: number };

function flights(host: HTMLElement, word: HTMLElement, seed: number): Flight[] {
  const box = host.getBoundingClientRect(), mark = word.getBoundingClientRect();
  const centre = { x: mark.left - box.left + mark.width / 2, y: mark.top - box.top + mark.height / 2 };
  return scatter(host, 34, seed, () => centre).map(p => {
    const dx = centre.x - p.x, dy = centre.y - p.y;
    return { ...p, dx, dy, delay: Math.round(Math.hypot(dx, dy) * 1.4) };
  });
}

export function Hero({ word, seed = 11 }: { word: string; seed?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const [pieces, setPieces] = useState<Flight[]>([]);

  useLayoutEffect(() => {
    const el = host.current, w = mark.current;
    if (!el || !w) return;
    const place = () => setPieces(flights(el, w, seed));
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [seed]);

  return (
    <div ref={host} className={styles.hero}>
      <div className={styles.burst} aria-hidden>
        {pieces.map((p, i) => {
          const flight = { left: p.x, top: p.y, opacity: p.opacity, '--dx': `${p.dx}px`, '--dy': `${p.dy}px`, animationDelay: `${p.delay}ms` } as CSSProperties;
          return p.glyph
            ? <b key={i} style={{ ...flight, fontSize: p.size }}>{p.glyph}</b>
            : <i key={i} style={{ ...flight, width: p.size, height: p.size }} />;
        })}
      </div>
      <div ref={mark} className={styles.word} data-keep-clear><Cast text={word} size="party" /></div>
    </div>
  );
}
