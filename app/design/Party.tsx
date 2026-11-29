import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Cast } from './Cast.tsx';
import styles from './Party.module.css';

export type Piece = { x: number; y: number; opacity: number; size: number; glyph?: string };
type Point = { x: number; y: number };

function seeded(seed: number) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

export function scatter(host: HTMLElement, count: number, seed: number, centreOf: (box: DOMRect) => Point = box => ({ x: box.width * 0.6, y: 60 })): Piece[] {
  const next = seeded(seed);
  const box = host.getBoundingClientRect();
  const keepClear = [...host.querySelectorAll<HTMLElement>('[data-keep-clear]')].map(el => {
    const b = el.getBoundingClientRect();
    return { l: b.left - box.left - 14, t: b.top - box.top - 10, r: b.right - box.left + 14, b: b.bottom - box.top + 10 };
  });
  const isClear = (x: number, y: number) => x > 10 && y > 10 && x < box.width - 10 && y < box.height - 10 && !keepClear.some(k => x > k.l && x < k.r && y > k.t && y < k.b);
  const { x: centreX, y: centreY } = centreOf(box);
  const pieces: Piece[] = [];
  for (let tries = 0; pieces.length < count && tries < count * 40; tries++) {
    const angle = next() * Math.PI * 2;
    const reach = 30 + next() * 160;
    const x = centreX + Math.cos(angle) * reach * 1.6;
    const y = centreY + Math.sin(angle) * reach * 0.6;
    if (!isClear(x, y)) continue;
    const opacity = 0.18 + next() * 0.6;
    pieces.push(next() < 0.22
      ? { x, y, opacity, size: 11 + Math.floor(next() * 8), glyph: '+*×·'[Math.floor(next() * 4)] ?? '+' }
      : { x, y, opacity, size: [3, 4, 5][Math.floor(next() * 3)] ?? 4 });
  }
  return pieces;
}

type PartyProps = { word: string; children: ReactNode; actions?: ReactNode; seed?: number };

export function Party({ word, children, actions, seed = 7 }: PartyProps) {
  const host = useRef<HTMLDivElement>(null);
  const [pieces, setPieces] = useState<Piece[]>([]);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const place = () => setPieces(scatter(el, 30, seed));
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [seed]);

  return (
    <div ref={host} className={styles.party}>
      <div className={styles.burst} aria-hidden>
        {pieces.map((p, i) => p.glyph
          ? <b key={i} style={{ left: p.x, top: p.y, fontSize: p.size, opacity: p.opacity }}>{p.glyph}</b>
          : <i key={i} style={{ left: p.x, top: p.y, width: p.size, height: p.size, opacity: p.opacity }} />)}
      </div>
      <div className={styles.word} data-keep-clear><Cast text={word} size="party" /></div>
      <div className={styles.out} data-keep-clear>{children}</div>
      {actions && <div className={styles.actions} data-keep-clear>{actions}</div>}
    </div>
  );
}
