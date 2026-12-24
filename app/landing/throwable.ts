type Axis = { at: number; speed: number; to: number };
type How = { rest: number; from?: number; wait?: number; home?: boolean; onDrop?: () => void; onDrag?: () => void };
const HELD = 56, SLOP = 6;
const carry = (speed: number) => (speed / 1000) * 0.992 / 0.008;

function step(a: Axis, seconds: number, response: number, damping: number) {
  const w = (2 * Math.PI) / response;
  a.speed += (w * w * (a.to - a.at) - 2 * damping * w * a.speed) * seconds;
  a.at += a.speed * seconds;
}

const inside = (axis: Axis, low: number, high: number) => Math.min(Math.max(axis.at + carry(axis.speed), axis.at - low), axis.at + high);

const following = (move: (e: PointerEvent) => void, up: (e: PointerEvent) => void) => (on: boolean) => {
  const change = on ? addEventListener : removeEventListener;
  change('pointermove', move as EventListener);
  change('pointerup', up as EventListener);
  change('pointercancel', up as EventListener);
};

const stopClick = (e: MouseEvent) => { e.stopPropagation(); e.preventDefault(); };
function ignoreNextClick() {
  addEventListener('click', stopClick, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', stopClick, true), 50);
}

export function throwable(el: HTMLElement, { rest, from = rest, wait = 0, home = false, onDrop, onDrag }: How) {
  const x: Axis = { at: 0, speed: 0, to: 0 }, y: Axis = { at: 0, speed: 0, to: 0 }, lift: Axis = { at: from, speed: 0, to: from };
  let held: { id: number; px: number; py: number; sx: number; sy: number; last: number; moved: boolean } | undefined, frame = 0, then = 0;
  const show = () => { el.style.transform = `translate3d(${x.at}px, ${y.at}px, 0) scale(${1 + (lift.at - rest) / 900})`; el.dataset.lift = lift.at.toFixed(1); };
  const run = (now: number) => {
    const seconds = Math.min(0.032, (now - (then || now)) / 1000);
    then = now;
    if (!held?.moved) { step(x, seconds, 0.5, 0.82); step(y, seconds, 0.5, 0.82); }
    step(lift, seconds, 0.35, 1);
    show();
    const quiet = Math.abs(x.speed) + Math.abs(y.speed) + Math.abs(lift.speed) < 0.5 && Math.abs(lift.to - lift.at) < 0.1 && !held;
    if (quiet) { frame = 0; then = 0; } else frame = requestAnimationFrame(run);
  };
  const wake = () => { frame ||= requestAnimationFrame(run); };
  const down = (e: PointerEvent) => {
    if (e.button) return;
    held = { id: e.pointerId, px: e.clientX, py: e.clientY, sx: x.at, sy: y.at, last: e.timeStamp, moved: false };
    lift.to = HELD;
    follow(true);
    wake();
  };
  const move = (e: PointerEvent) => {
    if (held?.id !== e.pointerId) return;
    const dx = e.clientX - held.px, dy = e.clientY - held.py;
    if (!held.moved && Math.hypot(dx, dy) < SLOP) return;
    if (!held.moved) { held.moved = true; try { el.setPointerCapture(e.pointerId); } catch (gone) { console.debug('The pointer left before the drag began', gone); } }
    const seconds = Math.max(0.004, (e.timeStamp - held.last) / 1000), nx = held.sx + dx, ny = held.sy + dy;
    x.speed = x.speed * 0.4 + ((nx - x.at) / seconds) * 0.6;
    y.speed = y.speed * 0.4 + ((ny - y.at) / seconds) * 0.6;
    held.last = e.timeStamp;
    x.at = nx; y.at = ny;
    onDrag?.();
  };
  const up = (e: PointerEvent) => {
    if (held?.id !== e.pointerId) return;
    if (held.moved && !home) {
      const r = el.getBoundingClientRect();
      x.to = inside(x, r.left - 12, innerWidth - 12 - r.right);
      y.to = inside(y, r.top - 12, innerHeight - 12 - r.bottom);
      ignoreNextClick();
    }
    if (held.moved) onDrop?.();
    held = undefined;
    follow(false);
    lift.to = rest;
    wake();
  };
  const follow = following(move, up);
  el.addEventListener('pointerdown', down);
  show();
  const landing = setTimeout(() => { if (!held) { lift.to = rest; wake(); } }, wait);
  const raise = (to: number) => { if (!held && Math.abs(lift.to - to) > 0.5) { lift.to = to; wake(); } };
  const stop = () => {
    clearTimeout(landing);
    cancelAnimationFrame(frame);
    el.removeEventListener('pointerdown', down);
    follow(false);
  };
  return { stop, raise };
}
