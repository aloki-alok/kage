import { useLayoutEffect, type RefObject } from 'react';

export type Room = '--main-left' | '--dock-h' | '--tab-h';

const measurers = new Map<Room, (() => void)[]>();

export function useRoom(el: RefObject<HTMLElement | null>, name: Room, read: (el: HTMLElement) => number) {
  useLayoutEffect(() => {
    const box = el.current, root = document.documentElement.style;
    if (!box) return;
    const measure = () => root.setProperty(name, `${Math.ceil(read(box))}px`);
    const stack = measurers.get(name) ?? [];
    measurers.set(name, [...stack, measure]);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => {
      watch.disconnect();
      const left = (measurers.get(name) ?? []).filter(m => m !== measure);
      measurers.set(name, left);
      root.removeProperty(name);
      left.at(-1)?.();
    };
  }, [el, name, read]);
}

export const heightOf = (el: HTMLElement) => el.offsetHeight;
export const leftOf = (el: HTMLElement) => el.getBoundingClientRect().left;
