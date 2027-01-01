import { createHash } from 'node:crypto'
import { heldCommand } from '../core/held.ts'
import { APPROVAL_ANSWER, type Task } from '../core/task.ts'
import type { Saved } from './store.ts'

const NAME = 'deferred-approvals'
const DENY_HOLDS = 'deny-holds'
const YES_TTL = 60 * 60_000
const CARD_TTL = 24 * 60 * 60_000
const OPEN_PER_KEY = 5

type Review = 'run' | 'hold'
type Call = { key: string; tool: string; input: Record<string, unknown>; task: Task; review?: Review }
type Row = Call & { at: number; yes?: number; always?: true }
type CardVerdict = { key: string; tool: string; kind: string; fp: string; owner: 'allow' | 'always' | 'deny' | 'expired'; review?: Review }

const FLAGS = ['run_in_background', 'dangerouslyDisableSandbox']
export const actingInput = (tool: string, input: Record<string, unknown>): Record<string, unknown> =>
  tool === 'Bash' ? Object.fromEntries(['command', ...FLAGS.filter(f => input[f])].map(f => [f, input[f]])) : input

const spendable = (r: Row, now: number) => r.yes !== undefined && now - r.at < CARD_TTL && now - r.yes < YES_TTL
const same = (r: Call, key: string, tool: string, input: Record<string, unknown>) =>
  r.key === key && r.tool === tool && JSON.stringify(actingInput(tool, r.input)) === JSON.stringify(actingInput(tool, input))

const fingerprint = (tool: string, input: Record<string, unknown>) => createHash('sha256').update(`${tool}\n${JSON.stringify(actingInput(tool, input))}`).digest('hex').slice(0, 12)
const holdKey = (key: string, tool: string, input: Record<string, unknown>) => `${key}\n${fingerprint(tool, tool === 'Bash' ? { command: input.command } : input)}`

const verdictOf = (c: Call, owner: CardVerdict['owner']): CardVerdict => ({
  key: c.key, tool: c.tool, kind: (c.tool === 'Bash' && heldCommand(String(c.input.command ?? ''))) || c.tool,
  fp: fingerprint(c.tool, c.input), owner, ...c.review && { review: c.review },
})

export function deferredApprovals(store: Saved, heard: (v: CardVerdict) => void = () => {}, holdDays: () => number = () => 0) {
  const holdMs = () => holdDays() * 24 * 60 * 60_000
  const holds = (now: number): Record<string, number> => Object.fromEntries(Object.entries((store.load(DENY_HOLDS) ?? {}) as Record<string, number>).filter(([, at]) => now - at < holdMs()))
  const putHolds = (h: Record<string, number>) => store.save(DENY_HOLDS, Object.keys(h).length ? h : undefined)
  const rows = (): Record<string, Row> => (store.load(NAME) ?? {}) as Record<string, Row>
  const put = (r: Record<string, Row>) => store.save(NAME, Object.keys(r).length ? r : undefined)
  const sweep = (r: Record<string, Row>, now: number) => {
    for (const [i, w] of Object.entries(r)) {
      if (w.yes === undefined && now - w.at >= CARD_TTL) { delete r[i]; heard(verdictOf(w, 'expired')) }
    }
  }
  return {
    add(c: Call & { id: string }, now: number) { const r = rows(); sweep(r, now); const { id, ...call } = c; r[id] = { ...call, at: now }; put(r) },
    answer(id: string, behavior: 'allow' | 'deny', now: number, always?: boolean): Call | undefined {
      const r = rows()
      const row = r[id]
      if (row && now - row.at >= CARD_TTL) { sweep(r, now); put(r); return undefined }
      if (!row || row.yes) return undefined
      if (behavior === 'allow') r[id] = { ...row, yes: now, ...always && { always: true as const } }; else delete r[id]
      put(r)
      if (behavior === 'deny' && holdMs() > 0) putHolds({ ...holds(now), [holdKey(row.key, row.tool, row.input)]: now })
      heard(verdictOf(row, behavior === 'deny' ? 'deny' : always ? 'always' : 'allow'))
      return row
    },
    waiting(key: string, tool: string, input: Record<string, unknown>, now: number): 'same' | 'full' | undefined {
      const r = rows()
      sweep(r, now)
      put(r)
      const open = Object.values(r).filter(w => w.key === key && w.yes === undefined)
      return open.some(w => same(w, key, tool, input)) ? 'same' : open.length >= OPEN_PER_KEY ? 'full' : undefined
    },
    open: (now: number) => Object.entries(rows()).filter(([, w]) => w.yes === undefined && now - w.at < CARD_TTL).sort(([, a], [, b]) => a.at - b.at)
      .map(([id, w]) => ({ id, key: w.key, tool: w.tool, input: w.input, at: w.at })),
    pending: (key: string, now: number) => Object.values(rows()).some(w => w.key === key && w.yes === undefined && now - w.at < CARD_TTL),
    deniedAt(key: string, tool: string, input: Record<string, unknown>, now: number): number | undefined {
      return holds(now)[holdKey(key, tool, input)]
    },
    unhold(kagelet: string, now: number): number {
      const live = holds(now), ofKagelet = (k: string) => k.split('\n')[0]!.endsWith(`#side-kagelet-${kagelet}`)
      const lifted = Object.keys(live).filter(ofKagelet)
      putHolds(Object.fromEntries(Object.entries(live).filter(([k]) => !ofKagelet(k))))
      return lifted.length
    },
    lapsed(now: number): Call[] {
      const r = rows(), over = Object.entries(r).filter(([, w]) => w.yes !== undefined && !spendable(w, now))
      for (const [id] of over) delete r[id]
      if (over.length) put(r)
      return over.map(([, w]) => w).filter(w => !w.always)
    },
    take(key: string, tool: string, input: Record<string, unknown>, now: number): boolean {
      const r = rows()
      sweep(r, now)
      const id = Object.keys(r).find(i => spendable(r[i]!, now) && same(r[i]!, key, tool, input))
      if (!id) { put(r); return false }
      delete r[id]
      put(r)
      return true
    },
  }
}

export function answerDeferred(a: ReturnType<typeof deferredApprovals>, send: (key: string, task: Task) => void, id: string, behavior: 'allow' | 'deny', now: number, always?: (c: Call) => void): boolean {
  const c = a.answer(id, behavior, now, !!always)
  if (!c) return false
  const text = behavior === 'allow' ? `The owner said yes to the card for ${c.tool}. Run that same call again now, with the same input.` : `The owner said no to the card for ${c.tool}. Do not run it. Tell the thread you stopped.`
  const { onComputer: _, ...task } = c.task
  const quoted = behavior === 'allow' && c.tool === 'Bash' ? ` The call: ${JSON.stringify(actingInput(c.tool, c.input))}` : ''
  send(c.key, { ...task, content: `${APPROVAL_ANSWER} ${text}${quoted}` })
  if (behavior === 'allow') always?.(c)
  return true
}

type LiveApproval = { id: string; key: string; tool: string; input: Record<string, unknown>; at: number }

export function liveApprovals() {
  const waiting = new Map<string, LiveApproval>()
  return {
    add(card: LiveApproval) { waiting.set(card.id, card) },
    drop(id: string) { waiting.delete(id) },
    open: () => [...waiting.values()].sort((a, b) => a.at - b.at),
  }
}
