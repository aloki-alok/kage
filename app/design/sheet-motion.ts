import { rubberBand, springAt, throwsShut } from './spring.ts';

type Stage = {
  height: () => number; now: () => number; paint: (y: number) => void; closed: () => void;
  frame: (run: () => void) => () => void; still: () => boolean; fade: (shown: boolean, then: () => void) => void;
};

const SPEED_WINDOW_MS = 80;

export function createSheetMotion(stage: Stage) {
  let y = 0, speed = 0, held = 0, running = false, cancel = () => {};
  let samples: { at: number; y: number }[] = [];
  const paint = (next: number) => { y = next; stage.paint(next); };

  function settle(to: number, then?: () => void) {
    cancel();
    if (stage.still()) {
      if (to === 0) paint(0);
      stage.fade(to === 0, () => then?.());
      return;
    }
    running = true;
    const from = y, begun = speed, start = stage.now();
    const step = () => {
      const now = springAt(from, to, begun, (stage.now() - start) / 1000);
      const landed = Math.abs(now.at - to) < 0.5 && Math.abs(now.speed) < 20;
      speed = landed ? 0 : now.speed;
      running = !landed;
      paint(landed ? to : now.at);
      if (landed) then?.();
      else cancel = stage.frame(step);
    };
    cancel = stage.frame(step);
  }

  function release() {
    const last = samples.at(-1), first = samples.find(s => stage.now() - s.at <= SPEED_WINDOW_MS);
    speed = last && first && last.at > first.at ? ((last.y - first.y) / (last.at - first.at)) * 1000 : 0;
    if (throwsShut(y, speed, stage.height())) settle(stage.height(), stage.closed);
    else if (stage.still()) paint(0);
    else settle(0);
  }

  return {
    open() {
      paint(stage.still() ? 0 : stage.height());
      speed = 0;
      settle(0);
    },
    show: () => settle(0),
    close: () => settle(stage.height(), stage.closed),
    moving: () => running,
    grab() {
      cancel();
      running = false;
      held = y;
      samples = [{ at: stage.now(), y }];
    },
    drag(by: number) {
      const next = held + by;
      paint(next < 0 ? rubberBand(next, stage.height()) : next);
      samples = [...samples.filter(s => stage.now() - s.at <= SPEED_WINDOW_MS), { at: stage.now(), y }];
    },
    release,
    stop: () => cancel(),
  };
}

export type SheetMotion = ReturnType<typeof createSheetMotion>;
