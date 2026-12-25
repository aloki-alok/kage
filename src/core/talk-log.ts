export type TalkLine = { at: string; what: string; task?: string; texts?: string[]; progress?: string[]; [more: string]: unknown }
type Result = { task: string; firstWord?: number; answer?: number }

type Waiting = { of: Result; since: number }

function toldNow(open: readonly Waiting[], at: number, answered: boolean) {
  for (const { of, since } of open) {
    of.firstWord ??= at - since
    if (answered) of.answer ??= at - since
  }
}

export function talkTimes(lines: readonly TalkLine[]): { firstSound: number[]; results: Result[]; silent: number } {
  const firstSound: number[] = [], results: Result[] = [], open: Waiting[] = []
  let clip: number | undefined
  for (const l of lines) {
    const at = Date.parse(l.at)
    if (l.what === 'clip') clip = at
    if (l.what === 'heard' && l.heard === '') clip = undefined
    if (l.what === 'sound' && clip !== undefined) { firstSound.push(at - clip); clip = undefined }
    if (l.what === 'task' || l.what === 'open') {
      const of: Result = { task: l.task ?? '' }
      results.push(of)
      open.push({ of, since: at })
    }
    if (l.what === 'news') {
      toldNow(open, at, Boolean(l.texts?.length))
      if (l.texts?.length) open.length = 0
    }
  }
  return { firstSound, results, silent: lines.filter(l => l.what === 'silent').length }
}

const secs = (ms: number | undefined) => ms === undefined ? 'never' : `${(ms / 1000).toFixed(1)} s`

export function talkReport(lines: readonly TalkLine[]): string {
  const { firstSound, results, silent } = talkTimes(lines), start = Date.parse(lines[0]?.at ?? '')
  const rows = lines.map(({ at, what, ...facts }) => `${`+${((Date.parse(at) - start) / 1000).toFixed(1)}`.padStart(8)}  ${what.padEnd(9)} ${Object.entries(facts).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')}`.trimEnd())
  const slowest = firstSound.length ? Math.max(...firstSound) : undefined
  return [
    ...rows, '',
    `Turns with sound: ${firstSound.length}${slowest === undefined ? '' : `, slowest first sound ${secs(slowest)}`}. Sounds that never played: ${silent}.`,
    ...results.map(r => `${JSON.stringify(r.task)}: first word ${secs(r.firstWord)}, answer ${secs(r.answer)}`),
  ].join('\n')
}
