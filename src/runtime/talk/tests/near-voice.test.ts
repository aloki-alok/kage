import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { nearVoice } from '../near-voice.ts'

function setup(t: TestContext, { here = true, starts = true, home = 'en' } = {}) {
  t.mock.method(console, 'error', () => {})
  const s = { here, starts, awake: false, loads: 0, fetches: 0, closed: 0, asked: [] as string[], fails: undefined as undefined | (() => void), arrive: () => {}, refuse: () => {} }
  const near = nearVoice('/none', {
    files: { folder: '/none', here: () => s.here, fetch: () => { s.fetches++; return new Promise<void>((done, no) => { s.arrive = () => { s.here = true; done() }; s.refuse = () => no(new Error('offline')) }) } },
    model: {
      ready: async () => { s.loads++; if (!s.starts) throw new Error('no start'); s.awake = true },
      awake: () => s.awake,
      ask: async ({ text, language }) => { s.asked.push(`${language} ${text}`); if (s.fails) { s.fails(); throw new Error('failed') } return Uint8Array.from([1, 2]) },
      close: () => { s.awake = false; s.closed++ },
    },
    retryMs: 30,
    home: async () => home || undefined,
  })
  const speaks = async (text = 'hi', locale?: string) => await near.say(text, locale) !== undefined
  return { near, s, speaks }
}
const soon = () => new Promise(r => setTimeout(r, 5))

test('it speaks the language of the talk, and leaves one it does not know to the built-in voice without loading', async t => {
  const { s, speaks } = setup(t)
  assert.equal(await speaks('好', 'zh_CN'), false)
  assert.equal(s.loads, 0)
  assert.equal(await speaks('namaste', 'hi_IN'), true)
  assert.equal(await speaks('hello'), true)
  assert.deepEqual([s.asked, s.loads], [['hi namaste', 'en hello'], 1])
})

test('with no language set it speaks the language of this Mac, and unknown ones and other scripts go to the built-in voice', async t => {
  const german = setup(t, { home: 'de' }), chinese = setup(t, { home: 'zh' }), unknown = setup(t, { home: '' }), english = setup(t)
  assert.equal(await german.speaks('Guten Tag'), true)
  assert.deepEqual(german.s.asked, ['de Guten Tag'])
  assert.equal(await german.speaks('Das kostet 500 Euro'), false)
  for (const { near, s, speaks } of [chinese, unknown]) {
    await near.warm()
    assert.equal(await speaks('你好'), false)
    assert.equal(s.loads, 0)
  }
  assert.equal(await english.speaks('Say 你好 to them'), false)
  assert.equal(await english.speaks('Café is fine'), true)
})

test('it loads while the talk opens', async t => {
  const { near, s } = setup(t)
  await near.warm('en_IN')
  assert.equal(s.loads, 1)
})

test('it gets numbers as words, and a language with no words for them leaves digits to the built-in voice', async t => {
  const { near, s, speaks } = setup(t)
  assert.equal(await speaks('It cost $12,500.', 'en_IN'), true)
  assert.equal(await speaks('कुल 500 रुपये', 'hi_IN'), false)
  assert.equal((await near.say('🙂', 'en'))?.length, 0)
  assert.deepEqual(s.asked, ['en It cost twelve thousand five hundred dollars.'])
})

test('a talk never waits for the download: the built-in voice speaks, and this one takes over when it arrived', async t => {
  const { s, speaks } = setup(t, { here: false })
  assert.equal(await speaks(), false)
  assert.equal(await speaks(), false)
  assert.equal(s.fetches, 1)
  s.arrive()
  assert.equal(await speaks(), true)
})

test('a failed download is tried again later, not at every sentence', async t => {
  const { s, speaks } = setup(t, { here: false })
  await speaks()
  s.refuse()
  await soon()
  await speaks()
  assert.equal(s.fetches, 1)
  await new Promise(r => setTimeout(r, 60))
  await speaks()
  assert.equal(s.fetches, 2)
})

test('a voice that cannot start is tried once, and again after the voices were closed', async t => {
  const { near, s, speaks } = setup(t, { starts: false })
  assert.equal(await speaks(), false)
  assert.equal(await speaks(), false)
  assert.equal(s.loads, 1)
  near.close()
  s.starts = true
  assert.equal(await speaks(), true)
})

test('a crash leaves the rest of the talk to the built-in voice, and a sentence it cannot say costs only that sentence', async t => {
  const { near, s, speaks } = setup(t)
  s.fails = () => {}
  assert.equal(await speaks('odd'), false)
  s.fails = undefined
  assert.equal(await speaks(), true)
  s.fails = () => { s.awake = false }
  assert.equal(await speaks(), false)
  s.fails = undefined
  assert.equal(await speaks(), false)
  near.close()
  assert.equal(await speaks(), true)
})

test('closing in the middle of a sentence is not a crash', async t => {
  const { near, s, speaks } = setup(t)
  s.fails = () => near.close()
  assert.equal(await speaks(), false)
  s.fails = undefined
  assert.equal(await speaks(), true)
})
