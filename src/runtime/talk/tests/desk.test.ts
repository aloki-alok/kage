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
      threads: { rows: Object.entries(state.states).map(([key, s]) => ({ key, state: s, place: key, connector: 'mac', lastSeen: Date.now() })) },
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
  const desk = await openDesk(h.ask, 'dm', undefined, 1)
  assert.deepEqual(desk.recent, [old])
  const wait = desk.news(soon())
  h.chats.dm!.entries.push(note('new'))
  assert.deepEqual((await wait)?.texts, ['new'])
})

test('a task in a Slack thread goes to its private chat, and the talk follows it there', async () => {
  const h = hub({ 'C0TEST1:1.1': { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'C0TEST1:1.1', undefined, 1)
  h.state.tell = { ok: true, key: 'mac:slack-1' }
  assert.deepEqual(await desk.hand('look', 'please look'), { key: 'mac:slack-1' })
  assert.equal(h.asked.at(-1)!.type, 'discuss')
  h.chats['mac:slack-1'] = { session: 's2', entries: [note('OLD answer from yesterday', 5), note('found it')] }
  assert.deepEqual((await desk.news(soon()))?.texts, ['found it'])
})

test('a refused task says why', async () => {
  const h = hub({})
  const desk = await openDesk(h.ask, 'dm', undefined, 1)
  h.state.tell = { refused: 'Kage is paused' }
  await assert.rejects(desk.hand('look', 'please look'), /Kage is paused/)
})

test('a card is told once, and one already open when the talk began is not news', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  h.state.cards = [{ id: 'old', key: 'dm', title: 'Old', at: 5 }]
  const desk = await openDesk(h.ask, 'dm', undefined, 1)
  h.state.cards.push({ id: 'new', key: 'dm', title: 'New', at: Date.now() + 9 }, { id: 'other', key: 'mac:x', title: 'Other', at: Date.now() + 9 })
  assert.deepEqual((await desk.news(soon()))?.cards.map(c => c.id), ['new'])
  assert.equal(await desk.news(AbortSignal.timeout(30)), undefined)
})

test('a chat that moves to a new session is read from its start', async () => {
  const h = hub({ dm: { session: 's1', entries: [note('a'), note('b')] } })
  const desk = await openDesk(h.ask, 'dm', undefined, 1)
  h.chats.dm = { session: 's2', entries: [note('fresh')] }
  assert.deepEqual((await desk.news(soon()))?.texts, ['fresh'])
})

test('a reply and its closing note are one piece of news, even when they arrive apart', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'dm', undefined, 1)
  h.chats.dm!.entries.push({ kind: 'reply', at: Date.now() + 9, text: 'Build is green.' })
  assert.deepEqual((await desk.news(soon()))?.texts, ['Build is green.'])
  h.chats.dm!.entries.push(note('I replied to you.'))
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
})

test('a task can go to another open session, and both chats are heard', async () => {
  const h = hub({ dm: { session: 's1', entries: [] }, 'mac:launch': { session: 's7', entries: [note('old', 5)] } })
  h.state.states = { dm: 'quiet', 'mac:launch': 'working' }
  const desk = await openDesk(h.ask, 'dm', undefined, 1)
  const n = desk.sessions().find(s => s.text.includes('mac:launch'))!.n
  assert.deepEqual(await desk.hand('ship it', 'ship it', n), { key: 'mac:launch', place: 'mac:launch' })
  assert.equal(h.asked.at(-1)!.key, 'mac:launch')
  h.state.states = {}
  h.chats['mac:launch']!.entries.push(note('shipped'))
  assert.deepEqual((await desk.news(soon()))?.texts, ['(from the session "mac:launch") shipped'])
  h.chats.dm!.entries.push(note('home news'))
  assert.deepEqual((await desk.news(soon()))?.texts, ['home news'])
  await desk.hand('stay', 'stay')
  assert.equal(h.asked.at(-1)!.key, 'dm')
  await assert.rejects(desk.hand('x', 'x', 99), /not in the list/)
})

test('a result found just before Kage stops answering is still told once it answers again', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  let down = false
  const desk = await openDesk(async q => { if (down && (q as { type: string }).type === 'cards') throw new Error('gone'); return h.ask(q) }, 'dm', undefined, 1)
  h.chats.dm!.entries.push(note('THE RESULT'))
  down = true
  await assert.rejects(desk.news(soon()), /gone/)
  down = false
  assert.deepEqual((await desk.news(soon()))?.texts, ['THE RESULT'])
})

test('another session is told once when it needs an answer, and stays unsaid when it only starts or ends work', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  h.state.states = { 'mac:a': 'working', 'mac:b': 'closed' }
  const desk = await openDesk(h.ask, 'dm', undefined, 1, 1)
  h.state.states = { 'mac:a': 'closed', 'mac:b': 'working' }
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
  h.state.states = { 'mac:a': 'closed', 'mac:b': 'asking' }
  const got = await desk.news(soon())
  assert.equal(got?.moved?.length, 1)
  assert.match(got!.moved![0]!, /mac:b.*waiting for their answer/)
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
})

test('a chat the talk already follows is never told twice', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  h.state.states = { dm: 'working' }
  const desk = await openDesk(h.ask, 'dm', undefined, 1, 1)
  h.state.states = { dm: 'closed' }
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
})

test('the talk opens knowing what waits for the owner and how long ago each was asked, and a list that fails to load does not stop it', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  h.state.cards = [{ id: 'c', key: 'mac:x', title: 'Delete the branch', at: 5 }]
  const ask = async (question: object) => {
    const { type } = question as { type: string }
    if (type === 'connectors') throw new Error('not now')
    return type === 'waiting' ? { rows: [{ thread: 'C1:1', what: 'Merge it?', place: '#eng', when: new Date(Date.now() - 3 * 86_400_000 - 60_000).toISOString() }, { thread: 'C1:2', what: 'Undated?', place: '#eng', when: '' }] } as never : h.ask(question)
  }
  assert.deepEqual((await openDesk(ask, 'dm', undefined, 1)).open, { waiting: ['Merge it? (in #eng, asked 3d ago)', 'Undated? (in #eng)'], cards: ['Delete the branch'], reaches: [] })
})

test('a task for a session that is open in a terminal says it has to wait', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  h.state.tell = { ok: true, held: true }
  const desk = await openDesk(h.ask, 'dm', undefined, 1)
  assert.deepEqual(await desk.hand('check', 'check it'), { key: 'dm', held: true })
})

const step = (id: string, title: string): ChatEntry => ({ kind: 'step', at: Date.now(), id, tool: 'Bash', title, detail: '' })
const spoken = (text: string): ChatEntry => ({ kind: 'asked', at: Date.now(), text })
const result = (of: string, failed = false): ChatEntry => ({ kind: 'result', at: Date.now(), of, text: '', failed, images: 0 })

test('a task that goes on without an answer tells what is done so far, once', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'dm', undefined, 1, 15_000, { firstMs: 20, againMs: 5_000 })
  h.state.states.dm = 'working'
  await desk.hand('Open YouTube', 'open youtube')
  h.chats.dm!.entries.push(step('t0', 'Old work'), spoken('open youtube'), result('t0'), step('t1', 'Open YouTube in Chrome'), result('t1'), step('t2', 'Read the page'))
  assert.deepEqual(await desk.news(soon()), { texts: [], cards: [], progress: ['Finished: Open YouTube in Chrome', 'Running now: Read the page'] })
  assert.equal(await desk.news(AbortSignal.timeout(60)), undefined)
  h.chats.dm!.entries.push(result('t2'), { kind: 'reply', at: Date.now() + 9, text: 'It is open.' })
  assert.deepEqual(await desk.news(soon()), { texts: ['It is open.'], cards: [] })
})

test('a quick answer is told with no word on progress before it', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'dm', undefined, 1, 15_000, { firstMs: 200, againMs: 5_000 })
  h.state.states.dm = 'working'
  await desk.hand('Open YouTube', 'open youtube')
  h.chats.dm!.entries.push(spoken('open youtube'), step('t1', 'Open it'), result('t1', true))
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
  h.chats.dm!.entries.push({ kind: 'reply', at: Date.now() + 9, text: 'Done.' })
  assert.deepEqual((await desk.news(soon()))?.texts, ['Done.'])
})

test('steps of other work are never told as the task they asked for', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'dm', undefined, 1, 15_000, { firstMs: 5, againMs: 5 })
  h.state.states.dm = 'working'
  await desk.hand('Open YouTube', 'open youtube')
  h.chats.dm!.entries.push(step('t1', 'Old work still running'), result('t1'))
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
  h.chats.dm!.entries.push(spoken('open youtube'), spoken('typed later by hand'), step('t2', 'Typed work'), result('t2'))
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
})

test('a task that stopped working tells no progress', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'dm', undefined, 1, 15_000, { firstMs: 5, againMs: 5 })
  h.state.states.dm = 'open'
  await desk.hand('Open YouTube', 'open youtube')
  h.chats.dm!.entries.push(spoken('open youtube'), step('t1', 'Open it'), result('t1'))
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
})

test('steps after words that are not theirs are not told, even while their task still waits', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  const desk = await openDesk(h.ask, 'dm', undefined, 1, 15_000, { firstMs: 5, againMs: 5 })
  h.state.states.dm = 'working'
  await desk.hand('Open YouTube', 'open youtube')
  h.chats.dm!.entries.push(spoken('something else'), step('t1', 'Other work'), result('t1'))
  assert.equal(await desk.news(AbortSignal.timeout(40)), undefined)
  h.chats.dm!.entries.push(spoken('open  youtube'), step('t2', 'Open it'), result('t2'))
  assert.deepEqual((await desk.news(soon()))?.progress, ['Finished: Open it'])
})

test('a learned name goes to the owner profile, and a refusal is told', async () => {
  const h = hub({ dm: { session: 's1', entries: [] } })
  const desk = await openDesk(async question => (question as { type: string }).type === 'profile' ? (h.asked.push({ ...question }), h.state.tell) as never : h.ask(question), 'dm', undefined, 1)
  await desk.learn('Priya')
  assert.deepEqual(h.asked.at(-1), { type: 'profile', action: 'set', key: 'words', value: 'Priya' })
  h.state.tell = { refused: 'Kage is paused' }
  await assert.rejects(desk.learn('Priya'), /Kage is paused/)
})

test('a task spoken in a call on the computer counts as typed there, and one spoken on a phone does not', async () => {
  for (const onComputer of [true, undefined] as const) {
    const h = hub({})
    const desk = await openDesk(h.ask, 'dm', onComputer, 1)
    await desk.hand('Check the server', 'check the server')
    const sent = h.asked.find(q => (q as { type: string }).type === 'tell') as { onComputer?: true }
    assert.equal(sent.onComputer, onComputer)
  }
})
