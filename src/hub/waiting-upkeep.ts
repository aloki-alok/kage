import { approvalCardBody, approvalCardText } from '../runtime/approval-card.ts'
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
    async postKept(c: { id: string; tool: string; preview: string }, channel: string, post: (text: string) => Promise<{ ts?: string }>) {
      const card = { where: 'kept for the app before a restart', description: '', preview: c.preview }
      const { ts } = await post(approvalCardText({ tool: c.tool, ...card }))
      o.ledgers.add('posted', [channel, ts!, 'card', c.id])
      marks.posted({ id: c.id, tool: c.tool, body: approvalCardBody(card), channel, ts: ts! })
    },
    cardHeard(id: string, behavior: 'allow' | 'deny', heard: boolean) {
      if (heard) marks.answered(id, behavior)
      return heard
    },
  }
}
