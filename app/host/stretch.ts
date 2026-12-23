const FRAME = 360;
const REACH = 180;
const STEP = 2;

function closest(sound: Float32Array, at: number, like: number): number {
  let best = at, most = -Infinity;
  for (let from = Math.max(0, at - REACH); from <= at + REACH; from += STEP) {
    let match = 0, power = 1e-9;
    for (let i = 0; i < FRAME; i += STEP) { const v = sound[from + i]!; match += v * sound[like + i]!; power += v * v; }
    const score = match / Math.sqrt(power);
    if (score > most) { most = score; best = from; }
  }
  return best;
}

export function stretcher(pace: () => number) {
  let sound = new Float32Array(0), like = 0, ideal = 0;

  function add(more: Float32Array) {
    const keep = Math.max(0, Math.min(like, Math.floor(ideal) - REACH)), next = new Float32Array(sound.length - keep + more.length);
    next.set(sound.subarray(keep));
    next.set(more, sound.length - keep);
    sound = next;
    like -= keep;
    ideal -= keep;
  }

  return {
    push(more: Float32Array): Float32Array<ArrayBuffer> {
      add(more);
      const out: number[] = [];
      while (Math.max(like, Math.round(ideal) + REACH) + FRAME * 2 <= sound.length) {
        const at = pace() === 1 ? like : closest(sound, Math.round(ideal), like);
        for (let i = 0; i < FRAME; i++) { const fade = i / FRAME; out.push(sound[like + i]! * (1 - fade) + sound[at + i]! * fade); }
        ideal = (pace() === 1 ? at : ideal) + FRAME * pace();
        like = at + FRAME;
      }
      return Float32Array.from(out);
    },
    rest(): Float32Array<ArrayBuffer> {
      const last = Float32Array.from(sound.subarray(like));
      sound = new Float32Array(0);
      like = 0;
      ideal = 0;
      return last;
    },
  };
}
