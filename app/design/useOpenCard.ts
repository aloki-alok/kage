import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { startAgain } from './still-press.ts';
import { focusAfter, nextOpen, type Choosable, type Opened } from './decision-open.ts';

const cardIn = (box: HTMLElement | null, id: string) => [...box?.querySelectorAll<HTMLElement>('[data-card]') ?? []].find(el => el.dataset.card === id);

export function focusCard(box: HTMLElement | null, id: string) {
  const card = cardIn(box, id);
  (card?.querySelector<HTMLElement>(':scope > button') ?? card)?.focus();
}

function whereFocus(box: HTMLElement | null) {
  const active = document.activeElement;
  if (!active || active === document.body) return 'lost';
  return box?.contains(active) ? 'here' : 'away';
}

export function useOpenCard(cards: readonly Choosable[], replacing: boolean, box: RefObject<HTMLElement | null>) {
  const acted = useRef<string>(undefined);
  const [view, setView] = useState<Opened>(() => nextOpen(undefined, cards, replacing));
  const ids = cards.map(c => c.id), key = ids.join('\n');
  useEffect(() => {
    const first = ids[0];
    if (!replacing || first === undefined) return;
    const frame = requestAnimationFrame(() => focusCard(box.current, first));
    return () => cancelAnimationFrame(frame);
  }, []);
  useLayoutEffect(() => {
    const next = nextOpen(view, cards, box.current?.matches(':hover, :focus-within') ?? false);
    setView(next);
    if (acted.current === undefined || ids.includes(acted.current)) return;
    acted.current = undefined;
    const target = focusAfter(whereFocus(box.current), next.id, ids);
    if (!target) return;
    requestAnimationFrame(() => (target === 'composer' ? document.querySelector<HTMLElement>('[data-composer]')?.focus() : focusCard(box.current, target.card)));
  }, [key]);
  return {
    open: view.id,
    pick: (id: string) => {
      const card = cardIn(box.current, id), top = card?.getBoundingClientRect().top;
      flushSync(() => setView(v => ({ ...v, id, picked: true })));
      const moved = card && top !== undefined ? card.getBoundingClientRect().top - top : 0;
      if (moved) {
        startAgain();
        card?.closest('[data-scroller]')?.scrollBy({ top: moved, behavior: 'instant' });
      }
      requestAnimationFrame(() => { if (whereFocus(box.current) === 'lost') focusCard(box.current, id); });
    },
    acting: (id: string) => { acted.current = id; },
  };
}
