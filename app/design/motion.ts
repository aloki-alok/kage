const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function spring(name: 'spring' | 'bounce') {
  const root = getComputedStyle(document.documentElement), easing = root.getPropertyValue(`--${name}`).trim();
  return { duration: Number.parseFloat(root.getPropertyValue(`--${name}-ms`)) || 480, easing: CSS.supports('transition-timing-function', easing) ? easing : 'ease-out' };
}

export type Size = { width: number; height: number };
const SIZING = 'size';

export function resizeFrom(el: HTMLElement, from: Size, to: Size): void {
  for (const a of el.getAnimations()) if (a.id === SIZING) a.cancel();
  if (still() || Math.abs(from.width - to.width) + Math.abs(from.height - to.height) < 1) return;
  const px = ({ width, height }: Size) => ({ width: `${width}px`, height: `${height}px` });
  el.animate([px(from), px(to)], { ...spring('spring'), id: SIZING });
}

export function slideFrom(el: HTMLElement, { x, y }: { x: number; y: number }): void {
  if (still() || Math.abs(x) + Math.abs(y) < 1) return;
  el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], spring('spring'));
}

export function glideFrom(el: HTMLElement, from: DOMRect, how: 'spring' | 'bounce' = 'spring'): void {
  if (still()) return;
  const to = el.getBoundingClientRect(), x = from.left + from.width / 2 - to.left - to.width / 2, y = from.top + from.height / 2 - to.top - to.height / 2;
  if (Math.abs(x) + Math.abs(y) < 1) return;
  el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], spring(how));
}
