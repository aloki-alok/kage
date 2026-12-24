import type { Ledgers } from '../runtime/ledger.ts'
import { log } from '../runtime/log.ts'
import { pullState } from '../runtime/pull-state.ts'
import type { Saved } from '../runtime/store.ts'
import { cardMarks } from './card-marks.ts'
import { waitingSettler } from './settle.ts'

type Open = { id: string }[]
type Options = { ledgers: Ledgers; saved: Saved; openCards: () => Open; edit: (channel: string, ts: string, text: string) => Promise<unknown> }

export function waitingUpkeep(o: Options) {
  const settler = waitingSettler({ ledgers: o.ledgers, pullState })
  const marks = cardMarks({ saved: o.saved, now: Date.now, open: () => new Set(o.openCards().map(c => c.id)), edit: o.edit })
  setInterval(() => void marks.sweep(), 5_000).unref()
  setInterval(() => { settler.checkPulls().catch(e => log('could not check pull requests', (e as Error).name)) }, 5 * 60_000).unref()
  return {
    ...settler,
    lateWords: marks.lateWords,
    cardPosted: marks.posted,
    keptCardPosted(c: { id: string; tool: string }, channel: string, ts: string) {
      o.ledgers.add('posted', [channel, ts, 'card', c.id])
      marks.posted({ id: c.id, tool: c.tool, channel, ts })
    },
    cardHeard(id: string, behavior: 'allow' | 'deny', heard: boolean) {
      if (heard) marks.answered(id, behavior)
      return heard
    },
  }
}
