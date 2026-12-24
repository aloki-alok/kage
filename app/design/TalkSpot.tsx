import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { Accent } from './accent.ts';
import type { Corner } from './float-snap.ts';
import { glideFrom } from './motion.ts';
import { useCornerDrag } from './useCornerDrag.ts';
import { usePhone } from './phone.ts';
import styles from './TalkSpot.module.css';

export type LastSpot = RefObject<DOMRect | undefined>;

function useArrival(el: RefObject<HTMLDivElement | null>, last: LastSpot) {
  useLayoutEffect(() => {
    const box = el.current;
    if (!box) return;
    if (last.current) glideFrom(box, last.current);
    return () => { last.current = box.getBoundingClientRect(); };
  }, [el, last]);
}

export function TalkDocked({ accent, last, children }: { accent: Accent; last: LastSpot; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useArrival(box, last);
  return <div ref={box} className={styles.docked} data-accent={accent}>{children}</div>;
}

export function TalkFloat({ accent, last, corner, onCorner, children }: { accent: Accent; last: LastSpot; corner: Corner; onCorner: (corner: Corner) => void; children: ReactNode }) {
  const { panel, handlers } = useCornerDrag(corner, onCorner);
  useArrival(panel, last);
  const phone = usePhone();
  return <div ref={panel} className={styles.float} data-accent={accent} data-corner={corner} data-phone={phone || undefined} data-talk-float data-over-dialogs aria-live="off" {...(!phone && handlers)}>{children}</div>;
}
