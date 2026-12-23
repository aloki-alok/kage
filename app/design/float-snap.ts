export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type Corner = (typeof CORNERS)[number];
export type Point = { x: number; y: number };

const SLOWING = 0.997;

export const isCorner = (name: string | undefined): name is Corner => CORNERS.some(c => c === name);

const ARROWS: Record<string, readonly [string, string]> = { ArrowUp: ['bottom', 'top'], ArrowDown: ['top', 'bottom'], ArrowLeft: ['right', 'left'], ArrowRight: ['left', 'right'] };

export function cornerByKey(corner: Corner, key: string): Corner | undefined {
  const way = ARROWS[key], next = way && corner.replace(way[0], way[1]);
  return isCorner(next) ? next : undefined;
}

export const landing = (pxPerMs: number) => pxPerMs * SLOWING / (1 - SLOWING);

export function cornerFor(center: Point, speed: Point, page: { width: number; height: number }): Corner {
  const x = center.x + landing(speed.x), y = center.y + landing(speed.y);
  return `${y < page.height / 2 ? 'top' : 'bottom'}-${x < page.width / 2 ? 'left' : 'right'}`;
}
