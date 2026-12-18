export type Side = { width: number; collapsed: boolean };

export const SIDE_NARROWEST = 240;
export const SIDE_WIDEST = 400;
const COLLAPSE_BELOW = 180;
const START: Side = { width: 300, collapsed: false };

const clampWidth = (width: number) => 2 * Math.round(Math.min(SIDE_WIDEST, Math.max(SIDE_NARROWEST, width)) / 2);

export function dragSide(x: number, before: Side): Side {
  if (!(x >= COLLAPSE_BELOW)) return { width: before.width, collapsed: true };
  return { width: clampWidth(x), collapsed: false };
}

export function toggleSide(side: Side): Side {
  return { ...side, collapsed: !side.collapsed };
}

export function readSide(raw: string | undefined): Side {
  let parsed: unknown;
  try { parsed = JSON.parse(raw ?? ''); } catch (e) { if (!(e instanceof SyntaxError)) throw e; return START; }
  if (typeof parsed !== 'object' || parsed === null || !('width' in parsed) || typeof parsed.width !== 'number' || !Number.isFinite(parsed.width)) return START;
  return { width: clampWidth(parsed.width), collapsed: 'collapsed' in parsed && parsed.collapsed === true };
}

export function writeSide(side: Side): string {
  return JSON.stringify(side);
}

export function endDrag(x: number, from: Side, landed: boolean): Side {
  return landed ? dragSide(x, from) : from;
}
