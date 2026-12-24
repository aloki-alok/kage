import { useEffect, useRef, useState } from 'react';
import { drawerShift, swipeCloses, swipeLocks } from './drawer-swipe.ts';

type Drag = { x: number; y: number; at: number; dx: number; lock: 'swipe' | 'scroll' | undefined };

export function useDrawerSwipe(onClose: (() => void) | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState<number>();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let drag: Drag | undefined;
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      drag = close.current && touch && event.touches.length === 1 && matchMedia('(max-width: 719px)').matches ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp, dx: 0, lock: undefined } : undefined;
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!drag || !touch || drag.lock === 'scroll') return;
      drag.dx = touch.clientX - drag.x;
      drag.lock ??= swipeLocks(drag.dx, touch.clientY - drag.y);
      if (drag.lock !== 'swipe') return;
      event.preventDefault();
      setShift(drawerShift(drag.dx, el.offsetWidth));
    };
    const end = (event: TouchEvent) => {
      const done = drag;
      drag = undefined;
      setShift(undefined);
      if (event.type === 'touchend' && done?.lock === 'swipe' && swipeCloses(done.dx, event.timeStamp - done.at, el.offsetWidth)) close.current?.();
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);
  return { ref, shift };
}
