import { openWaiting } from '../core/ledgers.ts'
import { oneLine } from '../core/text.ts'
import type { Saved } from '../runtime/store.ts'

const ASKS = 'connector-asks'
type Ledger = { add: (name: 'waiting', cells: string[]) => void; text: (name: 'waiting') => string }

export type ConnectorAsks = ReturnType<typeof connectorAsks>

export function connectorAsks(o: { ledgers: Ledger; saved: Saved; thread: () => string; say: (text: string) => Promise<boolean> }) {
  const asks = () => (o.saved.load(ASKS) ?? {}) as Record<string, string>
  const close = (what: string) => { if (openWaiting(o.ledgers.text('waiting')).some(i => i.thread === o.thread() && i.what === what)) o.ledgers.add('waiting', ['expired', o.thread(), '', what]) }
  return {
    async need(connectors: string[], text: string): Promise<boolean> {
      const fresh = connectors.filter(c => !(c in asks()))
      if (!fresh.length) return true
      if (!await o.say(text)) return false
      const what = oneLine(text)
      o.saved.save(ASKS, { ...asks(), ...Object.fromEntries(fresh.map(c => [c, what])) })
      o.ledgers.add('waiting', ['open', o.thread(), '', what])
      return true
    },
    back(connectors: string[]) {
      const left = Object.fromEntries(Object.entries(asks()).filter(([c]) => !connectors.includes(c)))
      const done = new Set(Object.values(asks()).filter(what => !Object.values(left).includes(what)))
      if (Object.keys(left).length === Object.keys(asks()).length) return
      o.saved.save(ASKS, left)
      for (const what of done) close(what)
    },
  }
}
