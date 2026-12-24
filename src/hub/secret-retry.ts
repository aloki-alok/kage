const WAITS = [30_000, 60_000, 120_000, 300_000, 900_000, 1_800_000, ...Array<number>(23).fill(3_600_000)]

type Retry = {
  commands: string[]; run: (command: string) => Promise<boolean>
  later?: (ms: number, run: () => void) => void; back: () => void; gaveUp: () => void
}

const wait = (ms: number, run: () => void) => void setTimeout(run, ms).unref()

export function retrySecrets({ commands, run, later = wait, back, gaveUp }: Retry, tries = 0) {
  const next = WAITS[tries]
  if (next === undefined) return gaveUp()
  later(next, () => void allRun(commands, run).then(ok => ok ? back() : retrySecrets({ commands, run, later, back, gaveUp }, tries + 1)))
}

async function allRun(commands: string[], run: Retry['run']) {
  for (const command of commands) if (!await run(command)) return false
  return true
}
