import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { movedByApp } from './still-press.ts';

export type ScrollMemory = { key: string; places: Map<string, { top: number; atEnd: boolean }> };

export const KeptScroll = createContext<ScrollMemory | undefined>(undefined);

const END_SLACK = 80;

export function useKeptScroll(name: string) {
  const memory = useContext(KeptScroll);
  const ref = useRef<HTMLDivElement>(null);
  const id = memory && `${memory.key} ${name}`;
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !memory || !id) return;
    const kept = memory.places.get(id);
    const follows = box.querySelector('[data-follows-end]') !== null;
    if (kept && !(kept.atEnd && follows)) {
      box.dataset.kept = '';
      movedByApp();
      box.scrollTop = kept.top;
    }
    const keep = () => memory.places.set(id, { top: box.scrollTop, atEnd: box.scrollHeight - box.scrollTop - box.clientHeight <= END_SLACK });
    box.addEventListener('scroll', keep, { passive: true });
    return () => box.removeEventListener('scroll', keep);
  }, [memory?.places, id]);
  return ref;
}
