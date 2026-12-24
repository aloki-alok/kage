import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { focusAfter, nextOpen, tooSoon, type Choosable, type Opened } from './decision-open.ts';

const cardIn = (box: HTMLElement | null, id: string) => [...box?.querySelectorAll<HTMLElement>('[data-card]') ?? []].find(el => el.dataset.card === id);

function focusCard(box: HTMLElement | null, id: string) {
  const card = cardIn(box, id);
  (card?.querySelector<HTMLElement>(':scope > button') ?? card)?.focus();
}

function whereFocus(box: HTMLElement | null) {
  const active = document.activeElement;
  if (!active || active === document.body) return 'lost';
  return box?.contains(active) ? 'here' : 'away';
}

export function useOpenCard(cards: readonly Choosable[], replacing: boolean, box: RefObject<HTMLElement | null>) {
  const movedAt = useRef(0), acted = useRef<string>(undefined);
  const [view, setView] = useState<Opened>(() => nextOpen(undefined, cards, replacing));
  const ids = cards.map(c => c.id), key = ids.join('\n');
  useEffect(() => {
    const first = ids[0];
    if (!replacing || first === undefined) return;
    const frame = requestAnimationFrame(() => focusCard(box.current, first));
    return () => cancelAnimationFrame(frame);
  }, []);
  useLayoutEffect(() => {
    movedAt.current = performance.now();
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
    pick: (id: string) => setView(v => ({ ...v, id, picked: true })),
    acting: (id: string) => { acted.current = id; },
    armed: (byPointer: boolean) => !tooSoon(byPointer, movedAt.current, performance.now()),
  };
}
