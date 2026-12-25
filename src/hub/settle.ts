import type { PullState } from '../core/handled.ts'
import { askState, openWaiting } from '../core/ledgers.ts'
import { oneLine } from '../core/text.ts'
import type { Ledgers } from '../runtime/ledger.ts'

type Answer = { text: string } | { refused: string }
type Mark = { thread: string; what: string; why: string }

export function waitingSettler(o: { ledgers: Ledgers; pullState: (url: string) => Promise<PullState | undefined> }) {
  const open = () => openWaiting(o.ledgers.text('waiting'))
  const setAside = (thread: string, what: string, why: string, sure: boolean) => o.ledgers.add('waiting', [sure ? 'settled' : 'likely', thread, '', what, why])
  return {
    ownerReplied(chat: string, thread: string) {
      const key = `${chat}:${thread}`
      for (const ask of open()) if (ask.thread === key && !ask.kind && !ask.takenBack) setAside(key, ask.what, 'You replied in the thread', false)
    },
    mark({ thread, what, why }: Mark): Answer {
      const ask = open().find(i => i.what === what && i.thread === thread)
      if (!ask) return { refused: 'that thread has no open question with exactly those words. Copy the question and its thread from the waiting tool' }
      if (ask.kind) return { refused: 'that one asks for a standing permission, so only the owner answers it' }
      if (ask.stopsJob) return { refused: 'that one decides whether a job stops, so only the owner answers it. With no answer, the job is paused' }
      if (ask.takenBack) return { refused: 'the owner took that one back, so it stays on their list until they answer it' }
      setAside(ask.thread, ask.what, oneLine(why).slice(0, 200), false)
      return { text: 'Moved to the owner\'s Handled list as probably handled. They can take it back.' }
    },
    reopen(c: { thread: string; what: string }): Answer {
      if (!askState(o.ledgers.text('waiting')).handled.some(h => h.thread === c.thread && h.what === c.what)) return { refused: 'That question is no longer on the Handled list.' }
      o.ledgers.add('waiting', ['reopened', c.thread, '', c.what])
      return { text: 'Back on your list.' }
    },
    async checkPulls() {
      const waits = () => open().filter(ask => ask.pull && !ask.kind && !ask.takenBack)
      for (const url of new Set(waits().map(ask => ask.pull!))) {
        const state = await o.pullState(url)
        if (state !== 'merged' && state !== 'closed') continue
        const why = state === 'merged' ? 'The pull request was merged' : 'The pull request was closed without a merge'
        for (const ask of waits()) if (ask.pull === url) setAside(ask.thread, ask.what, why, state === 'merged')
      }
    },
  }
}
