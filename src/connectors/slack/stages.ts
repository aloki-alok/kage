export function stageClock(heardAt?: number) {
  let last = heardAt ?? performance.now()
  const spent: string[] = []
  const done = (stage: string) => {
    const now = performance.now()
    spent.push(`${stage} ${Math.round(now - last)} ms`)
    last = now
  }
  if (heardAt !== undefined) done('heard')
  return { done, line: () => `slack task stages: ${spent.join(', ')}` }
}
