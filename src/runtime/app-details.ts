import { NAME, parseKagelet } from '../core/kagelets/kagelet.ts'
import { kageletRuns, type Run } from '../core/kagelets/view.ts'
import { dailyAverage, spendSince } from '../core/ledgers.ts'
import { readKagelets } from './kagelets/files.ts'

const RUNS_SHOWN = 10

type Ledgers = { runs: string; costs: string; reports: string }
export type KageletInfo = { name: string; job: string; objective?: string; runs: Run[] }

export function kageletInfo(o: { dir: string; ledgers: Ledgers; mask: (s: string) => string; now: number }) {
  return (name: string): KageletInfo | { refused: string } => {
    const file = NAME.test(name) ? readKagelets(o.dir).find(f => f.name === name) : undefined
    const k = file && parseKagelet(name, file.text)
    if (!k) return { refused: `no kagelet is named ${name}` }
    if ('error' in k) return { refused: `the kagelet ${name} cannot be read: ${k.error}` }
    const runs = kageletRuns(name, k.key, o.ledgers, o.now).slice(0, RUNS_SHOWN).map(r => ({ ...r, report: o.mask(r.report) }))
    return { name, job: o.mask(k.job), ...k.objective && { objective: o.mask(k.objective.objective) }, runs }
  }
}

export function spendNow(costs: string, now: number) {
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const today = spendSince(costs, midnight)
  const average = dailyAverage(costs, midnight)
  return { today: Math.round(today.reduce((a, r) => a + r.usd, 0) * 100) / 100, turns: today.reduce((a, r) => a + r.turns, 0), ...average !== undefined && { average } }
}
