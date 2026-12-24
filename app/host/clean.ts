export type Denoiser = (piece: Float32Array) => number;

export const CLEAN_RATE = 48_000;
export const CHUNK = 2880;
const PIECE = 480;
const STEP = 3;
const FULL = 32_768;

export function strength(chunk: Float32Array): number {
  return Math.sqrt(chunk.reduce((sum, v) => sum + v * v, 0) / chunk.length);
}

export function cleaned(chunk: Float32Array, denoise: Denoiser | undefined): { frame: Int16Array<ArrayBuffer>; voice: number | undefined } {
  const sound = chunk.map(v => v * FULL), frame = new Int16Array(chunk.length / STEP);
  let voices = 0;
  if (denoise) for (let at = 0; at < sound.length; at += PIECE) voices += denoise(sound.subarray(at, at + PIECE));
  for (let i = 0; i < frame.length; i++) {
    const mean = ((sound[i * STEP] ?? 0) + (sound[i * STEP + 1] ?? 0) + (sound[i * STEP + 2] ?? 0)) / STEP;
    frame[i] = Math.max(-FULL, Math.min(FULL - 1, mean));
  }
  return { frame, voice: denoise ? voices / (sound.length / PIECE) : undefined };
}
