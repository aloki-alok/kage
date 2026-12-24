import { dragStart } from './sheet-gesture.ts';
import type { SheetMotion } from './sheet-motion.ts';

function scrollerOf(target: EventTarget | null, sheet: HTMLElement) {
  for (let el = target instanceof Element ? target : null; el && el !== sheet; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return undefined;
}

export function listenForDrag(sheet: HTMLElement, motion: SheetMotion) {
  let from = { x: 0, y: 0 }, held: 'wait' | 'drag' | 'leave' = 'leave', onHandle = false, scroller: Element | undefined;
  const grab = (y: number) => { held = 'drag'; from = { ...from, y }; motion.grab(); };

  const start = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!touch || event.touches.length > 1) return;
    from = { x: touch.clientX, y: touch.clientY };
    scroller = scrollerOf(event.target, sheet);
    onHandle = event.target instanceof Element && event.target.closest('[data-grab]') !== null;
    held = 'wait';
    if (motion.moving()) grab(touch.clientY);
  };
  const move = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!touch || held === 'leave') return;
    if (held === 'wait') {
      const next = dragStart(touch.clientX - from.x, touch.clientY - from.y, onHandle, !scroller || scroller.scrollTop <= 0);
      if (next === 'drag') grab(touch.clientY);
      else held = next;
    }
    if (held !== 'drag') return;
    event.preventDefault();
    motion.drag(touch.clientY - from.y);
  };
  const end = () => {
    if (held === 'drag') motion.release();
    held = 'leave';
  };

  sheet.addEventListener('touchstart', start, { passive: true });
  sheet.addEventListener('touchmove', move, { passive: false });
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
  return () => {
    sheet.removeEventListener('touchstart', start);
    sheet.removeEventListener('touchmove', move);
    sheet.removeEventListener('touchend', end);
    sheet.removeEventListener('touchcancel', end);
  };
}
