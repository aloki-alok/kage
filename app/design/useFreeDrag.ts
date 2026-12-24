import { useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { heldInside, placeOf, stepByKey, type Place, type Point } from './float-place.ts';

type Grab = { id: number; x: number; y: number; at: Point; moved: boolean };

const SLOP = 3;
const page = () => ({ width: innerWidth, height: innerHeight });

export function useFreeDrag(onPlace: (place: Place) => void) {
  const panel = useRef<HTMLDivElement>(null), grab = useRef<Grab>(undefined), dragged = useRef(false);

  function down(event: PointerEvent<HTMLDivElement>) {
    const el = panel.current;
    if (!el || grab.current || event.button !== 0 || !el.contains(event.target as Node) || (event.target as Element).closest('button:not([data-grab]), input, select, [role=log]')) return;
    dragged.current = false;
    for (const moving of el.getAnimations()) moving.finish();
    grab.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: { x: 0, y: 0 }, moved: false };
    el.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const held = grab.current, el = panel.current;
    if (!held || !el || held.id !== event.pointerId) return;
    const by = { x: event.clientX - held.x, y: event.clientY - held.y };
    held.moved ||= Math.hypot(by.x, by.y) > SLOP;
    if (!held.moved) return;
    dragged.current = true;
    el.dataset.dragging = '';
    const box = el.getBoundingClientRect(), { x, y } = held.at;
    held.at = heldInside({ left: box.left - x, right: box.right - x, top: box.top - y, bottom: box.bottom - y }, by, page());
    el.style.transform = `translate(${held.at.x}px, ${held.at.y}px)`;
  }

  function up(event: PointerEvent<HTMLDivElement>) {
    const held = grab.current, el = panel.current;
    if (!held || !el || held.id !== event.pointerId) return;
    grab.current = undefined;
    if (!held.moved) return;
    const box = el.getBoundingClientRect();
    delete el.dataset.dragging;
    el.style.transform = '';
    onPlace(placeOf(box, page()));
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    const el = panel.current, button = (event.target as Element).closest('button'), step = stepByKey(event.key);
    if (!el || !step || !button || !el.contains(button)) return;
    event.preventDefault();
    const box = el.getBoundingClientRect(), by: Point = heldInside(box, step, page());
    onPlace(placeOf({ left: box.left + by.x, right: box.right + by.x, top: box.top + by.y, bottom: box.bottom + by.y }, page()));
  }

  const wasDragged = (event: MouseEvent) => event.detail > 0 && dragged.current;
  return { panel, wasDragged, handlers: { onKeyDown: key, onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up } };
}
