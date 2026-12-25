import { test } from 'node:test'
import assert from 'node:assert/strict'
import { talkVoice, type VoicePick } from '../../../core/talk.ts'
import type { Voice } from '../voice.ts'
import { voices } from '../voices.ts'

const near = talkVoice({}), far = talkVoice({ host: 'box', voice: 'aiden' }), quiet = new AbortController().signal

function setup() {
  const made: { pick: VoicePick; closed: boolean; dead: boolean; broken: boolean; beside: number; ready: () => void }[] = []
  const all = voices('/tmp', () => quiet, pick => new Promise<Voice>(done => {
    const one = { pick, closed: false, dead: false, broken: false, beside: made.filter(m => m.pick.host && !m.closed).length, ready: () => done({ async *speak() { if (one.broken) throw new Error('box is not answering'); yield Buffer.from(pick.host ?? 'mac') }, alive: () => !one.dead, close: () => { one.closed = true } }) }
    made.push(one)
    if (!pick.host) one.ready()
  }))
  const spoke: string[] = []
  const hear = async (pick: VoicePick) => { let heard = ''; for await (const c of all.speak('hi', quiet, pick, by => { spoke.push(by) })) heard += c.toString(); return heard }
  return { all, made, spoke, hear, hosts: () => made.filter(m => m.pick.host) }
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
