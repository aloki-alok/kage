export function traceLines(steps: readonly string[]): string[] {
  return steps.map((step, i) => `${i === steps.length - 1 ? '└─' : '├─'} ${step}`)
}
