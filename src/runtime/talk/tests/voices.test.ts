import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { talkVoice, type VoicePick } from '../../../core/talk.ts'
import type { Voice } from '../voice.ts'
import { voices } from '../voices.ts'

const near = talkVoice({}), far = talkVoice({ host: 'box', voice: 'aiden' }), quiet = new AbortController().signal

function setup() {
  const made: { pick: VoicePick; closed: boolean; dead: boolean; broken: boolean; beside: number; ready: () => void; answers: () => void; fails: () => void }[] = []
  const all = voices('/tmp', () => quiet, (pick, _note, answered) => new Promise<Voice>(done => {
    const one = { answers: answered, fails: () => { one.dead = true; one.ready() }, pick, closed: false, dead: false, broken: false, beside: made.filter(m => m.pick.host && !m.closed).length, ready: () => done({ async *speak() { if (one.broken) throw new Error('box is not answering'); yield Buffer.from(pick.host ?? 'mac') }, alive: () => !one.dead, close: () => { one.closed = true } }) }
    made.push(one)
    if (!pick.host) one.ready()
  }), 20)
  const spoke: string[] = []
  const hear = async (pick: VoicePick) => { let heard = ''; for await (const c of all.speak('hi', quiet, pick, by => { spoke.push(by) })) heard += c.toString(); return heard }
  const startsCall = async () => { const notes: string[] = []; const started = await Promise.race([all.forCall(far, t => { notes.push(t) }).then(() => true), sleep(200, false)]); return { started, notes } }
  return { startsCall, all, made, spoke, hear, hosts: () => made.filter(m => m.pick.host) }
}

test('while a newly picked computer wakes, the Mac speaks, and the computer takes over when it is ready', async () => {
  const s = setup()
  assert.equal(await s.hear(far), 'mac')
  s.hosts()[0]!.ready()
  await s.all.wake(far)
  assert.equal(await s.hear(far), 'box')
  assert.equal(s.hosts().length, 1)
})

test('another voice on the same computer starts nothing new', async () => {
  const s = setup(), first = s.all.wake(far)
  s.hosts()[0]!.ready()
  await first
  await s.hear(talkVoice({ host: 'box', voice: 'serena' }))
  assert.equal(s.hosts().length, 1)
})

test('a new folder or computer closes the old voice first, so two never fight for one graphics card', async () => {
  const s = setup(), first = s.all.wake(far)
  s.hosts()[0]!.ready()
  await first
  void s.all.wake(talkVoice({ host: 'box', voice: 'aiden', folder: 'other' }))
  await new Promise(r => setImmediate(r))
  assert.deepEqual(s.hosts().map(h => h.closed), [true, false])
  assert.equal(s.hosts()[1]!.beside, 0)
})

test('a voice that died is started again once, however many ask', async () => {
  const s = setup(), first = s.all.wake(far)
  s.hosts()[0]!.ready()
  await first
  s.hosts()[0]!.dead = true
  void s.all.wake(far)
  void s.all.wake(far)
  assert.equal(s.hosts().length, 2)
})

test('closing while a voice wakes closes it when it arrives', async () => {
  const s = setup(), first = s.all.wake(far)
  s.all.close()
  s.hosts()[0]!.ready()
  await first
  await new Promise(r => setImmediate(r))
  assert.equal(s.hosts()[0]!.closed, true)
  assert.equal(await s.hear(near), 'mac')
})

test('when the voice computer dies in a call, the Mac speaks and the computer is started again', async () => {
  const s = setup(), first = s.all.wake(far)
  s.hosts()[0]!.ready()
  await first
  s.hosts()[0]!.dead = true
  assert.equal(await s.hear(far), 'mac')
  assert.equal(await s.hear(far), 'mac')
  assert.equal(s.hosts().length, 2)
})

test('a sentence the voice computer fails to start is spoken by the Mac', async () => {
  const s = setup(), first = s.all.wake(far)
  s.hosts()[0]!.ready()
  await first
  s.hosts()[0]!.broken = true
  assert.equal(await s.hear(far), 'mac')
})

test('it tells which voice really spoke, also when the Mac had to step in', async () => {
  const s = setup()
  await s.hear(far)
  s.hosts()[0]!.ready()
  await s.all.wake(far)
  await s.hear(far)
  s.hosts()[0]!.broken = true
  await s.hear(far)
  assert.deepEqual(s.spoke, ['mac', 'aiden on box', 'mac'])
})

test('a call does not wait for a computer that is not answering: the Mac starts it and the call says so', async () => {
  const s = setup(), { started, notes } = await s.startsCall()
  assert.equal(started, true)
  assert.match(notes.at(-1)!, /box is not ready yet.*Mac voice/)
  assert.equal(await s.hear(far), 'mac')
})

test('a computer that answers late takes over in the same call', async () => {
  const s = setup()
  await s.startsCall()
  s.hosts()[0]!.answers()
  s.hosts()[0]!.ready()
  await s.all.wake(far)
  assert.equal(await s.hear(far), 'box')
  assert.equal(s.hosts().length, 1)
})

test('a call waits for a computer that answered and is loading its voice', async () => {
  const s = setup(), call = s.all.forCall(far, () => {})
  s.hosts()[0]!.answers()
  assert.equal(await Promise.race([call.then(() => 'started'), sleep(100, 'waiting')]), 'waiting')
  s.hosts()[0]!.ready()
  await call
  assert.equal(await s.hear(far), 'box')
})

test('after a computer failed, the next call starts at once and asks it again, also when the voices were closed in between', async () => {
  const s = setup(), failed = s.all.wake(far)
  s.hosts()[0]!.fails()
  await failed
  s.all.close()
  const call = s.all.forCall(far, () => {})
  s.hosts()[1]!.answers()
  assert.equal(await Promise.race([call.then(() => 'started'), sleep(100, 'waiting')]), 'started')
  s.hosts()[1]!.ready()
  await s.all.wake(far)
  assert.equal(await s.hear(far), 'box')
})

test('once the computer is back, calls wait for its voice again', async () => {
  const s = setup(), failed = s.all.wake(far)
  s.hosts()[0]!.fails()
  await failed
  const back = s.all.wake(far)
  s.hosts()[1]!.ready()
  await back
  s.all.close()
  const call = s.all.forCall(far, () => {})
  s.hosts()[2]!.answers()
  assert.equal(await Promise.race([call.then(() => 'started'), sleep(100, 'waiting')]), 'waiting')
  s.hosts()[2]!.ready()
  await call
})

test('a failure of one computer does not count against another', async () => {
  const s = setup(), failed = s.all.wake(far)
  s.hosts()[0]!.fails()
  await failed
  const call = s.all.forCall(talkVoice({ host: 'other', voice: 'aiden' }), () => {})
  s.hosts()[1]!.answers()
  assert.equal(await Promise.race([call.then(() => 'started'), sleep(100, 'waiting')]), 'waiting')
  s.hosts()[1]!.ready()
  await call
})
