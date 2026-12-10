export type Pane = { min: number; max: number; fallback: number };
export type Edge = 'left' | 'right';

export const SIDE: Pane = { min: 220, max: 420, fallback: 276 };
export const PANEL: Pane = { min: 280, max: 560, fallback: 352 };
export const CHAT_MIN = 360;

const clamp = (pane: Pane, px: number, room = Infinity) => Math.round(Math.max(pane.min, Math.min(pane.max, room, px)));

export const dragWidth = (pane: Pane, start: number, dx: number, edge: Edge, room = Infinity) => clamp(pane, edge === 'right' ? start + dx : start - dx, room);

export function savedWidth(pane: Pane, saved: string | undefined): number {
  const px = saved?.trim() ? Number(saved) : NaN;
  return Number.isFinite(px) ? clamp(pane, px) : pane.fallback;
}
