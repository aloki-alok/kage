import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { gone, keepLeaving, type Held } from './leaving.ts';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function fold(card: HTMLElement) {
  const styles = getComputedStyle(card);
  const timing: KeyframeAnimationOptions = { duration: parseFloat(styles.getPropertyValue('--move')) || 200, easing: styles.getPropertyValue('--ease') || 'ease-out', fill: 'forwards' };
  const from = { height: `${card.offsetHeight}px`, opacity: 1 };
  return card.animate(reduced() ? [{ opacity: 1 }, { opacity: 0 }] : [from, { height: '0px', opacity: 0 }], timing);
}

export function useFoldAway<T extends { id: string }>(cards: readonly T[], on: boolean, box: RefObject<HTMLElement | null>) {
  const held = useRef<Held<T>[]>([]), [, setFolded] = useState(0);
  held.current = on ? keepLeaving(held.current, cards) : cards.map(item => ({ item, leaving: false }));
  const leaving = held.current.filter(h => h.leaving).map(h => h.item.id).join('\n');
  useLayoutEffect(() => {
    if (!leaving) return;
    const folding = leaving.split('\n').map(id => {
      const card = [...box.current?.querySelectorAll<HTMLElement>('[data-card]') ?? []].find(el => el.dataset.card === id);
      const done = () => { held.current = gone(held.current, id); setFolded(n => n + 1); };
      const animation = card && fold(card);
      if (animation) animation.onfinish = done;
      else done();
      return animation;
    });
    return () => folding.forEach(animation => animation?.cancel());
  }, [leaving]);
  return held.current;
}
