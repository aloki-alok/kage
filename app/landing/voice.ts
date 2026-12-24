export function voiceLevel(): number {
  const t = performance.now() / 1000, breath = Math.max(0, Math.sin(t * 1.7) + 0.35);
  return Math.min(1, breath * (0.35 + 0.65 * Math.abs(Math.sin(t * 11.3) * Math.sin(t * 7.1 + 1.3))));
}
