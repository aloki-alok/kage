export const CHAIN_MS = 100;
const DRAG = 6;

export function ownScrolls() {
  let asked = -Infinity, chained = -Infinity, changed = -Infinity, latest = -Infinity;
  let from: { x: number; y: number } | undefined, dragging = false, held = false;
  const interrupt = () => { asked = chained = -Infinity; dragging = held = false; };
  return {
    interrupt,
    wheelOrKey: (at: number) => { asked = at; },
    touch: (x: number, y: number) => { interrupt(); from = { x, y }; },
    drag: (x: number, y: number, at: number) => {
      if (!from || (!dragging && Math.hypot(x - from.x, y - from.y) <= DRAG)) return;
      dragging = true;
      asked = at;
    },
    lift: (at: number) => { if (dragging) asked = at; from = undefined; dragging = false; },
    hold: (on: boolean) => { held = on; },
    contentChanged: (at: number) => { changed = at; interrupt(); },
    scrolled: (at: number) => {
      const own = at - changed >= CHAIN_MS && (held || dragging || at - asked < CHAIN_MS || at - chained < CHAIN_MS);
      chained = own ? at : -Infinity;
      if (own) latest = at;
      return own;
    },
    last: () => latest,
  };
}
