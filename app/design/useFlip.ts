import { useLayoutEffect, useRef, type RefObject } from 'react';

const MOVE_MS = 210;

export function useFlip(container: RefObject<HTMLElement | null>, signature: string) {
  const before = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const clear = () => { before.current.clear(); };
    root.addEventListener('scroll', clear, true);
    return () => root.removeEventListener('scroll', clear, true);
  }, [container]);
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const now = new Map<string, number>();
    root.querySelectorAll<HTMLElement>('[data-flip]').forEach(el => {
      const key = el.dataset.flip!;
      const top = el.getBoundingClientRect().top;
      now.set(key, top);
      const was = before.current.get(key);
      if (reduce || was === undefined || Math.abs(was - top) < 1) return;
      for (const animation of el.getAnimations()) if (animation.id === 'row-move') animation.cancel();
      el.animate([{ transform: `translateY(${was - top}px)` }, { transform: 'none' }], { id: 'row-move', duration: MOVE_MS, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    });
    before.current = now;
  }, [container, signature]);
}
