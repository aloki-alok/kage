import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { dragWidth, type Edge, type Pane } from './resize.ts';
import styles from './Resizer.module.css';

const KEY_STEP = 16;

export type Fit = { width: number; room: number };

type ResizerProps = {
  label: string;
  pane: Pane;
  width: number;
  edge: Edge;
  fit: () => Fit;
  onMove: (px: number) => void;
  onDone: (px: number | undefined) => void;
};

type Drag = { x: number; fit: Fit; last: number };

export function Resizer({ label, pane, width, edge, fit, onMove, onDone }: ResizerProps) {
  const drag = useRef<Drag>(undefined);
  const finish = useRef<() => void>(() => {});
  finish.current = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = undefined;
    delete document.documentElement.dataset.resizing;
    if (d.last !== d.fit.width) onDone(d.last);
    else onMove(width);
  };
  useEffect(() => () => finish.current(), []);

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const now = fit();
    drag.current = { x: event.clientX, fit: now, last: now.width };
    document.documentElement.dataset.resizing = '';
  };
  const follow = (event: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    d.last = dragWidth(pane, d.fit.width, event.clientX - d.x, edge, d.fit.room);
    onMove(d.last);
  };
  const step = (event: KeyboardEvent) => {
    const dx = event.key === 'ArrowRight' ? KEY_STEP : event.key === 'ArrowLeft' ? -KEY_STEP : 0;
    if (!dx) return;
    event.preventDefault();
    const now = fit();
    onDone(dragWidth(pane, now.width, dx, edge, now.room));
  };
  return (
    <div
      role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={width} aria-valuetext={`${width} pixels`} title="Drag to resize. Double-click to reset." aria-valuemin={pane.min} aria-valuemax={pane.max} tabIndex={0}
      className={styles.handle} data-edge={edge}
      onPointerDown={start} onPointerMove={follow} onPointerUp={() => finish.current()} onPointerCancel={() => finish.current()} onLostPointerCapture={() => finish.current()}
      onDoubleClick={() => onDone(undefined)} onKeyDown={step}
    />
  );
}
