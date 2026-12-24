import { pullNamed, type PullState } from '../core/handled.ts'
import { askState, openWaiting } from '../core/ledgers.ts'
import { oneLine } from '../core/text.ts'
import type { Ledgers } from '../runtime/ledger.ts'

type Answer = { text: string } | { refused: string }
type Mark = { what: string; why: string; from: string; owner: boolean }

export function waitingSettler(o: { ledgers: Ledgers; pullState: (url: string) => Promise<PullState | undefined> }) {
  const open = () => openWaiting(o.ledgers.text('waiting'))
  const setAside = (thread: string, what: string, why: string, sure: boolean) => o.ledgers.add('waiting', [sure ? 'settled' : 'likely', thread, '', what, why])
  return {
    ownerReplied(chat: string, thread: string) {
      const key = `${chat}:${thread}`
      for (const ask of open()) if (ask.thread === key && !ask.kind) setAside(key, ask.what, 'You replied in the thread', false)
    },
    mark({ what, why, from, owner }: Mark): Answer {
      const ask = open().find(i => i.what === what && (owner || i.thread === from))
      if (!ask) return { refused: 'no open question here has exactly those words. Copy it from the waiting tool. A question from another thread can be marked only in the owner\'s own task' }
      if (ask.kind) return { refused: 'that one asks for a standing permission, so only the owner answers it' }
      setAside(ask.thread, ask.what, oneLine(why).slice(0, 200), false)
      return { text: 'Moved to the owner\'s Handled list as probably handled. They can take it back.' }
    },
    reopen(c: { thread: string; what: string }): Answer {
      if (!askState(o.ledgers.text('waiting')).handled.some(h => h.thread === c.thread && h.what === c.what)) return { refused: 'That question is no longer on the Handled list.' }
      o.ledgers.add('waiting', ['reopened', c.thread, '', c.what])
      return { text: 'Back on your list.' }
    },
    async checkPulls() {
      const named = open().flatMap(ask => { const pull = ask.kind || ask.takenBack ? undefined : pullNamed(ask); return pull ? [{ ask, pull }] : [] })
      for (const url of new Set(named.map(n => n.pull.url))) {
        const state = await o.pullState(url)
        if (state !== 'merged' && state !== 'closed') continue
        const why = state === 'merged' ? 'The pull request was merged' : 'The pull request was closed without a merge'
        const still = open()
        for (const { ask, pull } of named) {
          if (pull.url === url && still.some(i => i.thread === ask.thread && i.what === ask.what)) setAside(ask.thread, ask.what, why, pull.sure && state === 'merged')
        }
      }
    },
  }
}
