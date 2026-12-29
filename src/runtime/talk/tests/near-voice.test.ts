import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { nearVoice } from '../near-voice.ts'

function setup(t: TestContext, { here = true, starts = true, home = 'en', patienceMs = 1_000 } = {}) {
  t.mock.method(console, 'error', () => {})
  const s = { here, starts, awake: false, loads: 0, fetches: 0, closed: 0, asked: [] as string[], fails: undefined as undefined | (() => void), arrive: () => {}, refuse: () => {}, started: () => {}, starting: undefined as undefined | Promise<void>, making: undefined as undefined | Promise<void> }
  const near = nearVoice('/none', {
    files: { folder: '/none', here: () => s.here, fetch: () => { s.fetches++; return new Promise<void>((done, no) => { s.arrive = () => { s.here = true; done() }; s.refuse = () => no(new Error('offline')) }) } },
    model: {
      ready: async () => { s.loads++; await s.starting; if (!s.starts) throw new Error('no start'); s.awake = true },
      awake: () => s.awake,
      ask: async ({ text, language }) => { s.asked.push(`${language} ${text}`); await s.making; if (s.fails) { s.fails(); throw new Error('failed') } return Uint8Array.from([1, 2]) },
      close: () => { s.awake = false; s.closed++ },
    },
    retryMs: 30,
    patienceMs,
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

test('a voice that cannot start gets a second try, then rests until the voices are closed', async t => {
  const { near, s, speaks } = setup(t, { starts: false })
  for (let sentence = 0; sentence < 4; sentence++) assert.equal(await speaks(), false)
  assert.equal(s.loads, 2)
  near.close()
  s.starts = true
  assert.equal(await speaks(), true)
})

test('a crash costs one sentence, and the voice is back for the next', async t => {
  const { s, speaks } = setup(t)
  s.fails = () => { s.awake = false }
  assert.equal(await speaks(), false)
  s.fails = undefined
  assert.equal(await speaks(), true)
  assert.equal(s.loads, 2)
})

test('a voice that crashes at every sentence is left alone after two', async t => {
  const { s, speaks } = setup(t)
  s.fails = () => { s.awake = false }
  for (let sentence = 0; sentence < 4; sentence++) assert.equal(await speaks(), false)
  assert.equal(s.asked.length, 2)
})

test('a slow start gives the built-in voice one sentence, and the same start serves the next', async t => {
  const { s, speaks } = setup(t, { patienceMs: 20 })
  s.starting = new Promise(done => { s.started = done })
  assert.equal(await speaks(), false)
  s.started()
  await soon()
  assert.equal(await speaks(), true)
  assert.equal(s.loads, 1)
})

test('a slow sentence is not a crash: the built-in voice speaks until it is done, then the same voice is back', async t => {
  const { s, speaks } = setup(t, { patienceMs: 20 })
  let done = () => {}
  s.making = new Promise(r => { done = r })
  assert.equal(await speaks('slow'), false)
  assert.equal(await speaks('meanwhile'), false)
  assert.deepEqual(s.asked, ['en slow'])
  done()
  await soon()
  assert.equal(await speaks('after'), true)
  assert.deepEqual([s.loads, s.closed], [1, 0])
})

test('a Mac that stays slow keeps the caller waiting less after the first slow sentence', async t => {
  const { s, speaks } = setup(t, { patienceMs: 400 })
  const waits: number[] = []
  for (let sentence = 0; sentence < 3; sentence++) {
    let done = () => {}
    s.making = new Promise(r => { done = r })
    const began = performance.now()
    assert.equal(await speaks(), false)
    waits.push(performance.now() - began)
    done()
    await soon()
  }
  assert.ok(waits[1]! < waits[0]! * 0.75 && waits[2]! < waits[0]! * 0.75, waits.join(' '))
})

test('a good sentence between two crashes clears the first one', async t => {
  const { s, speaks } = setup(t)
  for (let crash = 0; crash < 3; crash++) {
    s.fails = () => { s.awake = false }
    assert.equal(await speaks(), false)
    s.fails = undefined
    assert.equal(await speaks(), true)
  }
})

const passing = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
async function slowOnes({ s, speaks }: Pick<ReturnType<typeof setup>, 's' | 'speaks'>, count: number) {
  for (let i = 0; i < count; i++) {
    let done = () => {}
    s.making = new Promise<void>(r => { done = r })
    assert.equal(await speaks('slow'), false)
    done()
    await soon()
  }
}

test('after many slow sentences the good voice still has time to come back', async t => {
  const { s, speaks } = setup(t, { patienceMs: 1_000 })
  await slowOnes({ s, speaks }, 4)
  s.making = passing(150)
  assert.equal(await speaks('ordinary'), true)
})

test('a sentence in time gives the next one the full wait again', async t => {
  const { s, speaks } = setup(t, { patienceMs: 1_000 })
  await slowOnes({ s, speaks }, 1)
  s.making = undefined
  assert.equal(await speaks('in time'), true)
  s.making = passing(650)
  assert.equal(await speaks('long'), true)
})

test('a new talk starts with the full wait', async t => {
  const { near, s, speaks } = setup(t, { patienceMs: 1_000 })
  await slowOnes({ s, speaks }, 1)
  near.close()
  s.making = passing(650)
  assert.equal(await speaks('long'), true)
})

test('a sentence still being made when the voices close does not silence the next talk', async t => {
  const { near, s, speaks } = setup(t, { patienceMs: 20 })
  s.making = new Promise(() => {})
  assert.equal(await speaks(), false)
  near.close()
  s.making = undefined
  assert.equal(await speaks(), true)
})

test('a crash that lands after the voices closed does not count against the next talk', async t => {
  const { near, s, speaks } = setup(t)
  s.fails = () => { near.close(); s.awake = false }
  assert.equal(await speaks(), false)
  s.fails = () => { s.awake = false }
  assert.equal(await speaks(), false)
  s.fails = undefined
  assert.equal(await speaks(), true)
})

test('closing in the middle of a sentence is not a crash', async t => {
  const { near, s, speaks } = setup(t)
  s.fails = () => near.close()
  assert.equal(await speaks(), false)
  s.fails = undefined
  assert.equal(await speaks(), true)
})
