import { useEffect, type RefObject } from 'react';

const WIDE = '(min-width: 720px)';

export function useDrawerFocus(open: boolean, drawer: RefObject<HTMLElement | null>, page: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const side = drawer.current, main = page.current, wide = matchMedia(WIDE);
    if (!open || !side || !main || wide.matches) return;
    const block = () => { main.inert = !wide.matches; };
    block();
    wide.addEventListener('change', block);
    side.querySelector<HTMLElement>('button')?.focus();
    return () => {
      wide.removeEventListener('change', block);
      main.inert = false;
      requestAnimationFrame(() => {
        const at = document.activeElement;
        if (!at || at === document.body || side.contains(at)) main.querySelector<HTMLElement>('[data-opens-drawer]')?.focus();
      });
    };
  }, [open, drawer, page]);
}
