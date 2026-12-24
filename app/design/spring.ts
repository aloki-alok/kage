const RESPONSE_S = 0.35;
const OMEGA = (2 * Math.PI) / RESPONSE_S;
const GLIDE = 0.998;

export function springAt(from: number, to: number, speed: number, seconds: number) {
  const a = from - to, b = speed + OMEGA * a, decay = Math.exp(-OMEGA * seconds);
  return { at: to + (a + b * seconds) * decay, speed: (b - OMEGA * (a + b * seconds)) * decay };
}

const project = (speed: number) => ((speed / 1000) * GLIDE) / (1 - GLIDE);

export const throwsShut = (at: number, speed: number, height: number) => at + project(speed) > height / 2;

export const rubberBand = (over: number, size: number) => (over * size * 0.55) / (size + 0.55 * Math.abs(over));
