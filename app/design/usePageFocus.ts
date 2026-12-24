import { useEffect, useRef } from 'react';
import type { How } from './stack-layers.ts';

const nameOf = (el: Element) => el.getAttribute('data-focus') ?? el.getAttribute('aria-label') ?? el.textContent ?? '';
const CONTROLS = 'button, a[href], [tabindex]';

export function usePageFocus(top: string, how: How) {
  const stack = useRef<HTMLDivElement>(null);
  const openers = useRef(new Map<string, string>());
  const shown = useRef({ key: top, last: '' });

  useEffect(() => {
    const box = stack.current;
    if (!box) return;
    const note = (event: Event) => { if (event.target instanceof Element) shown.current.last = nameOf(event.target.closest(CONTROLS) ?? event.target); };
    box.addEventListener('click', note, true);
    return () => box.removeEventListener('click', note, true);
  }, []);

  useEffect(() => {
    const before = shown.current.key;
    if (before === top) return;
    shown.current.key = top;
    const page = stack.current?.querySelector(`[data-page="${CSS.escape(top)}"]`);
    if (!page) return;
    if (how === 'push') {
      openers.current.set(before, shown.current.last);
      page.querySelector<HTMLElement>('[data-back]')?.focus({ preventScroll: true });
      return;
    }
    const wanted = openers.current.get(top);
    if (wanted) [...page.querySelectorAll<HTMLElement>(CONTROLS)].find(el => nameOf(el) === wanted)?.focus({ preventScroll: true });
  }, [top, how]);

  return stack;
}
