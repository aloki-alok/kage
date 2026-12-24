import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { Accent } from './accent.ts';
import { cornerShift, type Corner, type Place } from './float-place.ts';
import { glideFrom, resizeFrom, slideFrom, type Size } from './motion.ts';
import { useFreeDrag } from './useFreeDrag.ts';
import { usePhone } from './phone.ts';
import styles from './TalkSpot.module.css';

export type LastSpot = RefObject<DOMRect | undefined>;
type Box = RefObject<HTMLDivElement | null>;

function useLeavesSpot(el: Box, last: LastSpot) {
  useLayoutEffect(() => {
    const box = el.current;
    return () => { last.current = box?.getBoundingClientRect(); };
  }, [el, last]);
}

function useSmoothSize(panel: Box, inner: Box, last: LastSpot, corner: Corner) {
  const goal = useRef<Size>(undefined);
  useLayoutEffect(() => {
    const el = panel.current, content = inner.current;
    if (!el || !content) return;
    const to = { width: content.offsetWidth, height: content.offsetHeight }, was = goal.current, from = last.current;
    goal.current = to;
    if (!was && from) {
      slideFrom(el, cornerShift(corner, from, el.getBoundingClientRect()));
      resizeFrom(el, from, to);
    } else if (was && (was.width !== to.width || was.height !== to.height)) {
      const sizing = el.getAnimations().some(a => a.id === 'size');
      resizeFrom(el, sizing ? { width: el.offsetWidth, height: el.offsetHeight } : was, to);
    }
  });
  useLayoutEffect(() => {
    const content = inner.current;
    if (!content) return;
    const watch = new ResizeObserver(() => { goal.current = { width: content.offsetWidth, height: content.offsetHeight }; });
    watch.observe(content);
    return () => watch.disconnect();
  }, [inner]);
}

export function TalkDocked({ accent, last, moved, children }: { accent: Accent; last: LastSpot; moved: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current && last.current) glideFrom(box.current, last.current);
  }, [last]);
  useLeavesSpot(box, last);
  return <div ref={box} className={styles.docked} data-accent={accent} data-moved={moved || undefined}>{children}</div>;
}

type FloatProps = { accent: Accent; last: LastSpot; moved: boolean; place: Place | undefined; onPlace: (place: Place) => void; mini: boolean; onOpen?: (() => void) | undefined; children: ReactNode };

export function TalkFloat({ accent, last, moved, place, onPlace, mini, onOpen, children }: FloatProps) {
  const { panel, handlers, wasDragged } = useFreeDrag(onPlace), inner = useRef<HTMLDivElement>(null);
  const phone = usePhone(), put = phone ? undefined : place, corner = put?.corner ?? 'bottom-right';
  const at = put && { '--x': `${put.x}px`, '--y': `${put.y}px` } as CSSProperties;
  useSmoothSize(panel, inner, last, corner);
  useLeavesSpot(panel, last);
  return (
    <div ref={panel} className={styles.float} style={at} data-placed={put ? '' : undefined} data-accent={accent} data-corner={corner} data-moved={moved || undefined} data-mini={mini || undefined} data-phone={phone || undefined} data-talk-float data-over-dialogs aria-live="off" {...(!phone && handlers)} onClick={onOpen && (event => { if (!wasDragged(event)) onOpen(); })}>
      <div ref={inner} className={styles.inner}>{children}</div>
    </div>
  );
}
