export const PRESENT_MS = 30_000

export function appPresence(now: () => number = Date.now) {
  let at = -Infinity
  return {
    seen() { at = now() },
    present: () => now() - at < PRESENT_MS,
  }
}
