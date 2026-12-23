import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AppCard, ChatEntry } from '../../../core/app-contract.ts'
import { openDesk } from '../desk.ts'

type Chat = { session: string; entries: ChatEntry[] }

function hub(chats: Record<string, Chat>) {
  const asked: Record<string, unknown>[] = []
  const state = { cards: [] as Partial<AppCard>[], states: {} as Record<string, string>, tell: { ok: true } as object }
  const ask = async (question: object) => {
    const q = question as { type: string; key: string; after?: number }
    asked.push(q as Record<string, unknown>)
    const chat = chats[q.key] ?? { session: '', entries: [] }
    const answers: Record<string, object> = {
      chat: { session: chat.session, entries: chat.entries.slice(q.after ?? 0), next: chat.entries.length },
      cards: { rows: state.cards },
      threads: { rows: Object.entries(state.states).map(([key, s]) => ({ key, state: s })) },
      tell: state.tell, discuss: state.tell,
    }
    return answers[q.type] as never
  }
  return { ask, asked, state, chats }
}
const note = (text: string, at = Date.now() + 60_000): ChatEntry => ({ kind: 'note', at, text })
const soon = () => AbortSignal.timeout(2_000)

test('only what arrives after the talk began is news', async () => {
  const old = note('old')
  const h = hub({ dm: { session: 's1', entries: [old] } })
  const desk = await openDesk(h.ask, 'dm', 1)
  assert.deepEqual(desk.recent, [old])
  const wait = desk.news(soon())
  h.chats.dm!.entries.push(note('new'))
  assert.deepEqual((await wait)?.texts, ['new'])
})

test('a task in a Slack thread goes to its private chat, and the talk follows it there', async () => {
  const h = hub({ 'C0TEST1:1.1': { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'C0TEST1:1.1', 1)
  h.state.tell = { ok: true, key: 'mac:slack-1' }
  assert.equal(await desk.hand('look', 'please look'), 'mac:slack-1')
  assert.equal(h.asked.at(-1)!.type, 'discuss')
  h.chats['mac:slack-1'] = { session: 's2', entries: [note('OLD answer from yesterday', 5), note('found it')] }
  assert.deepEqual((await desk.news(soon()))?.texts, ['found it'])
})

test('a refused task says why', async () => {
  const h = hub({})
  const desk = await openDesk(h.ask, 'dm', 1)
  h.state.tell = { refused: 'Kage is paused' }
  await assert.rejects(desk.hand('look', 'please look'), /Kage is paused/)
})

test('a card is told once, and one already open when the talk began is not news', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  h.state.cards = [{ id: 'old', key: 'dm', title: 'Old', at: 5 }]
  const desk = await openDesk(h.ask, 'dm', 1)
  h.state.cards.push({ id: 'new', key: 'dm', title: 'New', at: Date.now() + 9 }, { id: 'other', key: 'mac:x', title: 'Other', at: Date.now() + 9 })
  assert.deepEqual((await desk.news(soon()))?.cards.map(c => c.id), ['new'])
  assert.equal(await desk.news(AbortSignal.timeout(30)), undefined)
})

test('a chat that moves to a new session is read from its start', async () => {
  const h = hub({ dm: { session: 's1', entries: [note('a'), note('b')] } })
  const desk = await openDesk(h.ask, 'dm', 1)
  h.chats.dm = { session: 's2', entries: [note('fresh')] }
  assert.deepEqual((await desk.news(soon()))?.texts, ['fresh'])
})

test('a reply and its closing note are one piece of news, even when they arrive apart', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'dm', 1)
  h.chats.dm!.entries.push({ kind: 'reply', at: Date.now() + 9, text: 'Build is green.' })
  assert.deepEqual((await desk.news(soon()))?.texts, ['Build is green.'])
  h.chats.dm!.entries.push(note('I replied to you.'))
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
})
