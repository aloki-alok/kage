import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { dragSide, toggleSide, type Side } from './side-width.ts';

export type Edge = { side: Side; label: string; onChange: (next: Side, done: boolean) => void };

const SNAP_MS = 320;
const STEP_PX = 16;

const frameX = (event: PointerEvent<HTMLElement>) => event.clientX - (event.currentTarget.parentElement?.getBoundingClientRect().left ?? 0);

export function useEdgeDrag(edge: Edge | undefined) {
  const start = useRef<Side | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const [snapping, setSnapping] = useState(false);

  const change = (next: Side, done: boolean) => {
    if (!edge) return;
    if (next.collapsed !== edge.side.collapsed) {
      setSnapping(true);
      setTimeout(() => setSnapping(false), SNAP_MS);
    }
    edge.onChange(next, done);
  };
  const finish = (event: PointerEvent<HTMLElement>, landed: boolean) => {
    const from = start.current;
    if (!from || !edge) return;
    start.current = undefined;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    change(landed ? dragSide(frameX(event), from) : edge.side, true);
  };

  const handle = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!edge || event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      start.current = edge.side;
      setDragging(true);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (start.current) change(dragSide(frameX(event), start.current), false);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => finish(event, true),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => finish(event, false),
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (!edge) return;
      const { side } = edge;
      const next = event.key === 'Enter' || event.key === ' ' ? toggleSide(side)
        : event.key === 'ArrowLeft' && !side.collapsed ? dragSide(side.width - STEP_PX, side)
        : event.key === 'ArrowRight' ? (side.collapsed ? toggleSide(side) : dragSide(side.width + STEP_PX, side))
        : undefined;
      if (!next) return;
      event.preventDefault();
      change(next, true);
    },
  };
  return { handle, dragging, resizing: dragging && !snapping };
}
