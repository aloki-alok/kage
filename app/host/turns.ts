const QUIET_FRAMES = 7;
const LEAD_FRAMES = 20;
const LEAD_OVER_KAGE = 6;
const MAX_FRAMES = 1000;
const LOWEST = 0.012;
const LOUD_FRAMES = { overKage: 5, voiceUnknown: 3, voiceKnown: 2 };
const VOICE = 0.5;
const VOICE_FRAMES = 2;
const VOICE_GONE = 0.35;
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

export type Clip = { pcm: Int16Array<ArrayBuffer>; spoken: string };

export function oneClip(clips: readonly Clip[]): Clip {
  const last = clips.at(-1)!, ahead = joined(clips.slice(0, -1).map(c => c.pcm)).length;
  return { pcm: joined(clips.map(c => c.pcm)), spoken: `${clips[0]!.spoken.split('-')[0]}-${ahead + Number(last.spoken.split('-')[1])}` };
}

export function listener({ onStart, onEnd }: { onStart: () => void; onEnd: (frames: Int16Array[], spoken: string) => void }) {
  let floor = 0.004, loud = 0, voiced = 0, quiet = 0, before = 0, lead: Int16Array[] = [], clip: Int16Array[] | undefined, levels: number[] = [];
  const reset = () => { loud = 0; voiced = 0; quiet = 0; lead = []; clip = undefined; levels = []; };
  function steady(level: number): boolean {
    levels.push(level);
    if (levels.length > STEADY_FRAMES) levels.shift();
    return levels.length === STEADY_FRAMES && Math.max(...levels) < Math.min(...levels) * STEADY_SPREAD;
  }
  function push(frame: Int16Array, overKage: boolean, voice?: number): void {
    const level = loudness(frame), open = Math.max(LOWEST, floor * 3.5) * (overKage ? 2 : 1);
    if (clip) {
      clip.push(frame);
      quiet = level < open * 0.6 || (voice ?? 1) < VOICE_GONE ? quiet + 1 : 0;
      const noise = steady(level);
      if (noise) floor = level;
      if (!noise && quiet < QUIET_FRAMES && clip.length < MAX_FRAMES) return;
      const done = clip, spoken = [done.slice(0, before), done.slice(0, done.length - quiet)].map(part => joined(part).length).join('-');
      reset();
      return onEnd(done, spoken);
    }
    floor += (level - floor) * (level < floor ? 0.3 : 0.01);
    lead.push(frame);
    loud = level > open ? loud + 1 : 0;
    voiced = loud ? voiced + Number((voice ?? 1) > VOICE) : 0;
    const enough = overKage ? LOUD_FRAMES.overKage : voice === undefined ? LOUD_FRAMES.voiceUnknown : LOUD_FRAMES.voiceKnown;
    if (loud >= enough && voiced >= VOICE_FRAMES) { clip = lead; before = Math.max(0, lead.length - loud); quiet = 0; return onStart(); }
    while (lead.length > (overKage ? LEAD_OVER_KAGE + loud : LEAD_FRAMES)) lead.shift();
  }
  return { push, reset, speaking: () => Boolean(clip) };
}
