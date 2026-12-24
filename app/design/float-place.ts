const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type Corner = (typeof CORNERS)[number];
export type Point = { x: number; y: number };
export type Place = Point & { corner: Corner };
type Edges = { left: number; right: number; top: number; bottom: number };
type Page = { width: number; height: number };

export const EDGE = 12;
const STEP = 24;

const isCorner = (name: unknown): name is Corner => CORNERS.some(c => c === name);

export function placeOf(box: Edges, page: Page): Place {
  const left = box.left + box.right <= page.width, top = box.top + box.bottom <= page.height;
  return { corner: `${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}`, x: left ? box.left : page.width - box.right, y: top ? box.top : page.height - box.bottom };
}

function fieldsOf(saved: string | undefined): Record<string, unknown> {
  if (!saved?.startsWith('{')) return {};
  try {
    return JSON.parse(saved) as Record<string, unknown>;
  } catch (e) {
    if (e instanceof SyntaxError) return {};
    throw e;
  }
}

export function placeFrom(saved: string | undefined): Place | undefined {
  const { corner, x, y } = fieldsOf(saved);
  return isCorner(corner) && typeof x === 'number' && typeof y === 'number' ? { corner, x, y } : undefined;
}

const within = (shift: number, start: number, end: number, size: number) => Math.max(EDGE - start, Math.min(shift, size - EDGE - end));

export function heldInside(box: Edges, by: Point, page: Page): Point {
  return { x: within(by.x, box.left, box.right, page.width), y: within(by.y, box.top, box.bottom, page.height) };
}

const STEPS: Record<string, Point> = { ArrowUp: { x: 0, y: -STEP }, ArrowDown: { x: 0, y: STEP }, ArrowLeft: { x: -STEP, y: 0 }, ArrowRight: { x: STEP, y: 0 } };
export const stepByKey = (key: string): Point | undefined => STEPS[key];

export function cornerShift(corner: Corner, from: Edges, to: Edges): Point {
  const [across, along] = [corner.endsWith('left') ? 'left' : 'right', corner.startsWith('top') ? 'top' : 'bottom'] as const;
  return { x: from[across] - to[across], y: from[along] - to[along] };
}
