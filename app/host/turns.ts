const QUIET_FRAMES = 10;
const QUICK_QUIET_FRAMES = 7;
const LEAD_FRAMES = 6;
const MAX_FRAMES = 1000;
const LOWEST = 0.012;
const STEADY_FRAMES = 50;
const STEADY_SPREAD = 1.5;

export function loudness(frame: Int16Array): number {
  let sum = 0;
  for (const v of frame) sum += (v / 32768) ** 2;
  return Math.sqrt(sum / frame.length);
}

export function joined(frames: readonly Int16Array[]): Int16Array<ArrayBuffer> {
  const all = new Int16Array(frames.reduce((n, f) => n + f.length, 0));
  let at = 0;
  for (const f of frames) { all.set(f, at); at += f.length; }
  return all;
}

export function listener({ onStart, onEnd, quick = () => false }: { onStart: () => void; onEnd: (frames: Int16Array[]) => void; quick?: () => boolean }) {
  let floor = 0.004, loud = 0, quiet = 0, lead: Int16Array[] = [], clip: Int16Array[] | undefined, levels: number[] = [];
  const reset = () => { loud = 0; quiet = 0; lead = []; clip = undefined; levels = []; };
  function steady(level: number): boolean {
    levels.push(level);
    if (levels.length > STEADY_FRAMES) levels.shift();
    return levels.length === STEADY_FRAMES && Math.max(...levels) < Math.min(...levels) * STEADY_SPREAD;
  }
  function push(frame: Int16Array, overKage: boolean): void {
    const level = loudness(frame), open = Math.max(LOWEST, floor * 3.5) * (overKage ? 2 : 1);
    if (clip) {
      clip.push(frame);
      quiet = level < open * 0.6 ? quiet + 1 : 0;
      const noise = steady(level);
      if (noise) floor = level;
      if (!noise && quiet < (quick() ? QUICK_QUIET_FRAMES : QUIET_FRAMES) && clip.length < MAX_FRAMES) return;
      const done = clip;
      reset();
      return onEnd(done);
    }
    floor += (level - floor) * (level < floor ? 0.3 : 0.01);
    lead.push(frame);
    loud = level > open ? loud + 1 : 0;
    if (loud >= (overKage ? 5 : 3)) { clip = lead; quiet = 0; return onStart(); }
    if (lead.length > LEAD_FRAMES + loud) lead.shift();
  }
  return { push, reset, speaking: () => Boolean(clip) };
}
