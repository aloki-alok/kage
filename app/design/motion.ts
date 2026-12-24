const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function spring(name: 'spring' | 'bounce') {
  const root = getComputedStyle(document.documentElement), easing = root.getPropertyValue(`--${name}`).trim();
  return { duration: Number.parseFloat(root.getPropertyValue(`--${name}-ms`)) || 480, easing: CSS.supports('transition-timing-function', easing) ? easing : 'ease-out' };
}

export function glideFrom(el: HTMLElement, from: DOMRect, how: 'spring' | 'bounce' = 'spring'): void {
  if (still()) return;
  const to = el.getBoundingClientRect(), x = from.left + from.width / 2 - to.left - to.width / 2, y = from.top + from.height / 2 - to.top - to.height / 2;
  if (Math.abs(x) + Math.abs(y) < 1) return;
  el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], spring(how));
}
