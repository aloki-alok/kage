import { useLayoutEffect, type RefObject } from 'react';

export type Room = '--main-left' | '--dock-h';

export function useRoom(el: RefObject<HTMLElement | null>, name: Room, read: (el: HTMLElement) => number) {
  useLayoutEffect(() => {
    const box = el.current, root = document.documentElement.style;
    if (!box) return;
    const measure = () => root.setProperty(name, `${Math.ceil(read(box))}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => { watch.disconnect(); root.removeProperty(name); };
  }, [el, name, read]);
}

export const heightOf = (el: HTMLElement) => el.offsetHeight;
export const leftOf = (el: HTMLElement) => el.getBoundingClientRect().left;
