const SLOP = 6;

export function dragStart(dx: number, dy: number, onHandle: boolean, atTop: boolean): 'wait' | 'drag' | 'leave' {
  if (Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy)) return 'leave';
  if (Math.abs(dy) <= SLOP) return 'wait';
  if (onHandle) return 'drag';
  return dy > 0 && atTop ? 'drag' : 'leave';
}
