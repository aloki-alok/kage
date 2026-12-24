import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { cornerByKey, cornerFor, type Corner } from './float-snap.ts';
import { glideFrom } from './motion.ts';

type Grab = { id: number; x: number; y: number; atX: number; atY: number; moved: boolean; trail: { x: number; y: number; at: number }[] };

const SLOP = 6;
const TRAIL_MS = 90;

function speedOf(trail: Grab['trail'], now: number) {
  const recent = trail.filter(p => now - p.at < TRAIL_MS), first = recent[0], last = recent.at(-1);
  if (!first || !last || last.at === first.at) return { x: 0, y: 0 };
  return { x: (last.x - first.x) / (last.at - first.at), y: (last.y - first.y) / (last.at - first.at) };
}

export function useCornerDrag(corner: Corner, onCorner: (corner: Corner) => void) {
  const panel = useRef<HTMLDivElement>(null), grab = useRef<Grab>(undefined);

  function down(event: PointerEvent<HTMLDivElement>) {
    const el = panel.current;
    if (!el || event.button !== 0 || !el.contains(event.target as Node) || (event.target as Element).closest('button, input, select, [role=log]')) return;
    const shown = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    for (const moving of el.getAnimations()) moving.cancel();
    el.style.transform = `translate(${shown.e}px, ${shown.f}px)`;
    grab.current = { id: event.pointerId, x: event.clientX, y: event.clientY, atX: shown.e, atY: shown.f, moved: false, trail: [] };
    el.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const held = grab.current, el = panel.current;
    if (!held || !el || held.id !== event.pointerId) return;
    const x = event.clientX - held.x, y = event.clientY - held.y;
    held.moved ||= Math.hypot(x, y) > SLOP;
    if (!held.moved) return;
    held.trail.push({ x: event.clientX, y: event.clientY, at: event.timeStamp });
    el.dataset.dragging = '';
    el.style.transform = `translate(${held.atX + x}px, ${held.atY + y}px)`;
  }

  function up(event: PointerEvent<HTMLDivElement>) {
    const held = grab.current, el = panel.current;
    if (!held || !el || held.id !== event.pointerId) return;
    grab.current = undefined;
    const from = el.getBoundingClientRect(), center = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
    const next = held.moved && event.type !== 'pointercancel' ? cornerFor(center, speedOf(held.trail, event.timeStamp), { width: innerWidth, height: innerHeight }) : corner;
    delete el.dataset.dragging;
    el.style.transform = '';
    settle(el, from, next);
  }

  function settle(el: HTMLDivElement, from: DOMRect, next: Corner) {
    el.dataset.corner = next;
    glideFrom(el, from, 'bounce');
    if (next !== corner) onCorner(next);
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    const el = panel.current, button = (event.target as Element).closest('button'), next = cornerByKey(corner, event.key);
    if (!el || !next || !button || !el.contains(button)) return;
    event.preventDefault();
    settle(el, el.getBoundingClientRect(), next);
  }

  return { panel, handlers: { onKeyDown: key, onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up } };
}
