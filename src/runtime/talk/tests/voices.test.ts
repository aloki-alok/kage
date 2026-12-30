import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { talkVoice, type VoicePick } from '../../../core/talk.ts'
import type { Voice } from '../voice.ts'
import { neverQuiet, voiceTold, voices } from '../voices.ts'

const near = talkVoice({}), far = talkVoice({ host: 'box', voice: 'aiden' })

function setup(answerMs = 20) {
  const made: { pick: VoicePick; closed: boolean; dead: boolean; broken: boolean; silent: boolean; stuck: boolean; dies: boolean; beside: number; ready: () => void; fails: () => void }[] = []
  const all = voices(pick => new Promise<Voice>(done => {
    const one = { fails: () => { one.dead = true; one.ready() }, pick, closed: false, dead: false, broken: false, silent: false, stuck: false, dies: false, beside: made.filter(m => m.pick.host && !m.closed).length, ready: () => done({ async *speak() { if (one.silent) await new Promise(() => {}); if (one.broken) throw new Error('box is not answering'); yield Buffer.from(pick.host ?? 'mac'); if (one.dies) throw new TypeError('terminated'); if (one.stuck) await new Promise(() => {}) }, alive: () => !one.dead, close: () => { one.closed = true } }) }
    made.push(one)
    if (!pick.host) one.ready()
  }), { answerMs, quietMs: 40 })
  const spoke: string[] = []
  const hear = async (pick: VoicePick, reply = new AbortController().signal) => { let heard = ''; for await (const c of all.speak('hi', reply, pick, by => { spoke.push(by) })) heard += c.toString(); return heard }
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
  s.hosts()[0]!.broken = false
  assert.equal(await s.hear(far), 'box')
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

test('a call does not wait for a computer that is off, or slow to load its voice: the Mac starts it and the call says so', async () => {
  const s = setup(), { started, notes } = await s.startsCall()
  assert.equal(started, true)
  assert.match(notes.at(-1)!, /box is not ready yet.*Mac voice/)
  assert.equal(await s.hear(far), 'mac')
})

test('a computer that answers late takes over in the same call', async () => {
  const s = setup()
  await s.startsCall()
  s.hosts()[0]!.ready()
  await s.all.wake(far)
  assert.equal(await s.hear(far), 'box')
  assert.equal(s.hosts().length, 1)
})

test('after a computer failed, the next call starts at once and asks it again, also when the voices were closed in between', async () => {
  const s = setup(1_000), failed = s.all.wake(far)
  s.hosts()[0]!.fails()
  await failed
  s.all.close()
  assert.equal((await s.startsCall()).started, true)
  s.hosts()[1]!.ready()
  await s.all.wake(far)
  assert.equal(await s.hear(far), 'box')
})

test('a computer that is back, or another one, gets its moment to answer again', async () => {
  const s = setup(1_000), failed = s.all.wake(far)
  s.hosts()[0]!.fails()
  await failed
  const other = s.all.forCall(talkVoice({ host: 'other', voice: 'aiden' }), () => {})
  assert.equal(await Promise.race([other.then(() => 'started'), sleep(100, 'waiting')]), 'waiting')
  s.hosts()[1]!.ready()
  await other
  s.all.close()
  assert.equal((await s.startsCall()).started, false)
  s.hosts()[2]!.ready()
})

test('one reply keeps one voice: a computer that gets ready in the middle speaks from the next reply', async () => {
  const s = setup(), reply = new AbortController().signal
  assert.equal(await s.hear(far, reply), 'mac')
  s.hosts()[0]!.ready()
  await s.all.wake(far)
  assert.equal(await s.hear(far, reply), 'mac')
  assert.equal(await s.hear(far), 'box')
})

test('a computer that falls silent, before or inside a sentence, loses the reply to the Mac and is started again', async () => {
  for (const fault of ['silent', 'stuck'] as const) {
    const s = setup(), first = s.all.wake(far), reply = new AbortController().signal
    s.hosts()[0]!.ready()
    await first
    s.hosts()[0]![fault] = true
    assert.equal(await s.hear(far, reply), fault === 'silent' ? 'mac' : 'boxmac')
    assert.equal(s.hosts()[0]!.closed, true)
    assert.equal(await s.hear(far, reply), 'mac')
    assert.equal(s.hosts().length, 2)
  }
})

test('when the computer dies inside a sentence, the Mac says that sentence whole', async () => {
  const s = setup(), first = s.all.wake(far)
  s.hosts()[0]!.ready()
  await first
  s.hosts()[0]!.dies = true
  assert.equal(await s.hear(far), 'boxmac')
})

test('hanging up and calling again does not wait a second time for a computer that is still not ready', async () => {
  const s = setup(150)
  await s.startsCall()
  const again = s.all.forCall(far, () => {})
  assert.equal(await Promise.race([again.then(() => 'started'), sleep(60, 'waiting')]), 'started')
  assert.equal(s.hosts().length, 1)
})

test('a computer that keeps going quiet is tried twice in a call, then left until the next one', async () => {
  const s = setup(), first = s.all.wake(far)
  for (const at of [0, 1]) {
    s.hosts()[at]!.silent = true
    s.hosts()[at]!.ready()
    await (at ? s.all.wake(far) : first)
    await s.hear(far)
    await s.hear(far)
  }
  assert.equal(s.hosts().length, 2)
  assert.equal((await s.startsCall()).started, true)
  assert.equal(s.hosts().length, 3)
})

test('when the caller cuts in, the Mac does not take over the sentence', async () => {
  const s = setup(), first = s.all.wake(far), stop = new AbortController()
  s.hosts()[0]!.ready()
  await first
  s.hosts()[0]!.dies = true
  const heard: string[] = []
  await assert.rejects(async () => { for await (const c of s.all.speak('hi', stop.signal, far)) { heard.push(c.toString()); stop.abort() } })
  assert.deepEqual(heard, ['box'])
})

function told() {
  const logged: string[] = [], shown: string[] = [], spokenBy = voiceTold((_, facts) => { logged.push(...Object.values(facts ?? {})) })
  return { logged, says(voice: string, pick: VoicePick) { shown.length = 0; spokenBy(voice, pick, why => { shown.push(why) }); return shown[0] } }
}
const studio = { host: 'studio', folder: 'v', speaker: 'aiden', language: 'auto' } as const

test('a caller is told why the voice changed, once, and only when the voice computer caused it', () => {
  const { says, logged } = told()
  assert.equal(says('mac', studio), 'studio is late, so the Mac speaks')
  assert.equal(says('mac', studio), undefined)
  assert.equal(says('aiden on studio', studio), 'studio is ready, so Aiden speaks')
  assert.equal(says('mac', studio), 'studio stopped, so the Mac speaks')
  assert.equal(says('serena on studio', { ...studio, speaker: 'serena' as const }), 'studio is ready, so Serena speaks')
  assert.equal(says('aiden on studio', studio), undefined)
  assert.deepEqual(logged, ['mac', 'aiden on studio', 'mac', 'serena on studio', 'aiden on studio'])
})

test('a voice the owner picked in Settings during a call is never blamed on a computer', () => {
  const { says } = told()
  assert.equal(says('aiden on studio', studio), undefined)
  assert.equal(says('mac', {}), undefined)
  assert.equal(says('aiden on studio', studio), undefined)
  assert.equal(says('mac', { ...studio, host: 'attic' }), 'attic is late, so the Mac speaks')
})

test('a voice that drags one word out for ten seconds is stopped, and ordinary speech is not', async () => {
  const second = Buffer.alloc(24_000 * 2)
  let made = 0
  const drags: Voice = { async *speak() { for (made = 0; made < 10; made++) yield second }, alive: () => true, close: () => {} }
  const secondsOf = async (text: string) => { let heard = 0; for await (const c of neverQuiet(drags, { text, signal: new AbortController().signal, pick: far })) heard += c.length / second.length; return heard }
  assert.ok(await secondsOf('Okay.') <= 4)
  assert.ok(made < 5)
  assert.equal(await secondsOf('Customers holding numbers will stop seeing that list fail for a few minutes when a hold expires.'), 10)
})
