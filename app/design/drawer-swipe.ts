const LOCK_PX = 10;
const FLICK_PX_PER_MS = 0.5;

export function swipeLocks(dx: number, dy: number): 'swipe' | 'scroll' | undefined {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_PX) return undefined;
  return Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'scroll';
}

export function drawerShift(dx: number, width: number): number {
  return Math.max(-width, Math.min(0, dx));
}

export function swipeCloses(dx: number, ms: number, width: number): boolean {
  if (dx >= 0) return false;
  return -dx >= width / 3 || -dx / Math.max(ms, 1) >= FLICK_PX_PER_MS;
}
