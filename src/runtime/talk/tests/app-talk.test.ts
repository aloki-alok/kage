import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TalkStep } from '../../../core/talk.ts'
import { appTalk } from '../index.ts'
import type { Parts } from '../line.ts'

async function setup(t: TestContext, { newsMs, lostMs, room = mkdtempSync(join(tmpdir(), 'kage-talk-')), broken }: { broken?: string; newsMs?: number; lostMs?: number; room?: string } = {}) {
  const log = { opening: 0, mostOpening: 0, forgotten: [] as string[], judged: [] as number[] }
  const parts = (key: string): Parts => ({
    hear: async () => 'hello',
    whose: async pcm => { log.judged.push(pcm.length); return undefined },
    brain: { async *think() { yield `This is ${key}.` }, used: () => ({ answers: 0, read: 0, reused: 0, wrote: 0 }), fresh: () => false, forget: () => { log.forgotten.push(key) } },
    async *speak() { yield Buffer.alloc(2) },
    desk: { learn: async () => {}, recent: [], open: { waiting: [], cards: [], reaches: [] }, sessions: () => [], hand: async () => ({ key }), news: signal => new Promise(r => { signal.addEventListener('abort', () => r(undefined)) }) },
    cap: { full: () => false, add: () => {} },
  })
  const talk = appTalk({
    room, lostMs, newsMs, model: { awake: () => true, ready: async () => {}, close: () => {}, voiceOf: async () => [1, 0] }, ask: async () => ({}) as never, settings: () => ({ talk: {}, name: 'kage' }),
    open: async key => {
      log.mostOpening = Math.max(log.mostOpening, ++log.opening)
      await new Promise(r => setTimeout(r, 20))
      log.opening--
      if (broken) throw new Error(broken)
      return parts(key)
    },
  })
  const server = createServer((req, res) => { const u = new URL(req.url!, 'http://x'); void talk.handle(req, res, u.pathname.slice(1) as TalkStep, u.searchParams, true) })
  await new Promise<void>(r => { server.listen(0, '127.0.0.1', r) })
  t.after(() => { talk.close(); server.closeAllConnections(); server.close() })
  const step = async (path: string, body?: Buffer<ArrayBuffer>) => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/${path}`, { method: 'POST', ...body && { body } })).text()
  const opening = async () => { while (!log.mostOpening) await new Promise(r => setImmediate(r)) }
  return { log, step, room, talk, opening }
}
const clip = Buffer.alloc(4)
const logged = (room: string) => { const dir = join(room, 'log'); return readdirSync(dir).sort().flatMap(f => readFileSync(join(dir, f), 'utf8').trim().split('\n').map(l => JSON.parse(l) as Record<string, unknown>)) }

test('a second window takes the talk over, and the first can neither speak in it nor end it', async t => {
  const { step, log } = await setup(t)
  assert.match(await step('start?key=a&talk=first'), /This is a\./)
  assert.match(await step('start?key=b&talk=second'), /This is b\./)
  assert.deepEqual(log.forgotten, ['a'])
  assert.match(await step('turn?talk=first', clip), /"gone"/)
  assert.match(await step('news?talk=first'), /"gone"/)
  await step('end?talk=first')
  assert.match(await step('turn?talk=second', clip), /This is b\./)
})

test('a talk counts as going on from the moment it opens until it ends, so an update never cuts it', async t => {
  const { step, talk, opening } = await setup(t)
  assert.equal(talk.talking(), false)
  const starting = step('start?key=a&talk=first')
  await opening()
  assert.equal(talk.talking(), true)
  await starting
  assert.equal(talk.talking(), true)
  await step('end?talk=first')
  assert.equal(talk.talking(), false)
})

test('two starts at once open their parts one after the other, and only the last one lives', async t => {
  const { step, log, opening } = await setup(t)
  const [first, second] = await Promise.all([step('start?key=a&talk=first'), opening().then(() => step('start?key=b&talk=second'))])
  assert.equal(log.mostOpening, 1)
  assert.doesNotMatch(first, /This is/)
  assert.match(second, /This is b\./)
})

test('news that is still being waited for ends with the talk', async t => {
  const { step } = await setup(t)
  await step('start?key=a&talk=first')
  const news = step('news?talk=first')
  await new Promise(r => setTimeout(r, 20))
  await step('end?talk=first')
  assert.match(await news, /"end":true/)
})

test('a quiet talk answers the wait for news in time, so the page never takes silence for a lost Kage', async t => {
  const { step } = await setup(t, { newsMs: 30 })
  await step('start?key=a&talk=first')
  assert.equal(await step('news?talk=first'), '{"end":true}\n')
})

test('a window that disappears without saying so ends its talk', async t => {
  const { step, log } = await setup(t, { lostMs: 60 })
  await step('start?key=a&talk=first')
  const waiting = step('news?talk=first')
  await new Promise(r => setTimeout(r, 150))
  assert.deepEqual(log.forgotten, [])
  await step('turn?talk=first', clip)
  void waiting.catch((e: Error) => assert.match(e.message, /terminated|fetch failed/))
  await step('start?key=b&talk=second')
  await new Promise(r => setTimeout(r, 150))
  assert.deepEqual(log.forgotten, ['a', 'b'])
})

test('a talk is written down as it happens, with what the page heard of it', async t => {
  const { step, room } = await setup(t)
  await step('start?key=dm&talk=talk-0001')
  await step('turn?talk=talk-0001&cut=early', clip)
  await step('mark?talk=talk-0001&what=played&ms=120')
  await step('mark?talk=another-1&what=silent&ms=9')
  await step('end?talk=talk-0001')
  const lines = logged(room)
  assert.deepEqual(lines.map(l => l.what), ['start', 'say', 'sound', 'used', 'clip', 'heard', 'say', 'sound', 'used', 'played', 'end'])
  assert.equal(lines.find(l => l.what === 'clip')!.cut, 'early')
  assert.equal(lines.find(l => l.what === 'heard')!.heard, 'hello')
})

test('a talk that could not start writes down why', async t => {
  const { step, room } = await setup(t, { broken: 'The microphone program did not build' })
  await step('start?key=dm&talk=talk-0001')
  const lines = logged(room)
  assert.ok(lines.some(l => l.what === 'error' && l.error === 'The microphone program did not build'))
  assert.equal(lines.find(l => l.what === 'end')!.why, 'did not start')
})

test('a talk that another window took over says so in its log', async t => {
  const { step, room } = await setup(t)
  await step('start?key=a&talk=talk-0001')
  await step('start?key=b&talk=talk-0002')
  await step('news?talk=talk-0001')
  const lines = logged(room)
  assert.equal(lines.find(l => l.what === 'end')!.why, 'another talk started')
  assert.ok(lines.some(l => l.what === 'gone'))
})

test('the page can teach Kage a voice, and a refusal says why', async t => {
  const s = await setup(t), reading = Buffer.from(new Int16Array(16_000 * 9).fill(3000).buffer)
  assert.equal(await s.step('voices'), '{"on":false,"taught":false,"others":[]}')
  assert.match(await s.step('only-me?on=1'), /Teach Kage your voice first/)
  assert.match(await s.step('teach', Buffer.alloc(63 * 32_000)), /longer than a minute/)
  assert.equal(await s.step('teach', reading), '{"on":false,"taught":true,"others":[]}')
  assert.equal(await s.step('whose', reading), '{"whose":{"mine":true,"score":1}}')
})

test('the page says which part of a turn is speech, and only that part is judged', async t => {
  const { step, log } = await setup(t)
  await step('start?key=dm&talk=talk-0001')
  await step('turn?talk=talk-0001&spoken=100-300', Buffer.alloc(1000))
  await step('turn?talk=talk-0001', Buffer.alloc(1000))
  assert.deepEqual(log.judged, [400, 1000])
})
