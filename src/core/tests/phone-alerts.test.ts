import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phonePlan } from '../notify-plan.ts'
import { cardRequest, phoneAlerts, type Look } from '../phone-alerts.ts'

const NOTHING: Look = { threads: [], waiting: [], cards: [] }
const chat = (state: string, over: object = {}) => ({ key: 'mac:1', connector: 'mac', state, ...over })
const S = 1_000

function watch(first: Look = NOTHING) {
  let at = 0, kept = phoneAlerts(undefined, first, at).next
  return (seconds: number, look: Partial<Look>) => {
    at += seconds * S
    const { next, send } = phoneAlerts(kept, { ...NOTHING, ...look }, at)
    kept = next
    return send.map(a => `${phonePlan(a).title} -> ${a.open}`)
  }
}

test('a question or a card that is still open after 20 seconds reaches the phone once', () => {
  const after = watch(), cards = [{ id: 'c1', key: 'C0TEST:1.1' }], waiting = [{ when: '2026-12-31T10:00', thread: 'mac:2' }]
  assert.deepEqual(after(10, { cards, waiting }), [])
  assert.deepEqual(after(10, { cards, waiting }), [])
  assert.deepEqual(after(10, { cards, waiting }), ['Kage has a question -> mac:2', 'Kage needs your yes -> C0TEST:1.1'])
  assert.deepEqual(after(600, { cards, waiting }), [])
})

test('what was answered on the computer within 20 seconds never reaches the phone', () => {
  const after = watch(), cards = [{ id: 'c1', key: 'dm' }]
  after(10, { cards })
  assert.deepEqual(after(10, {}), [])
  assert.deepEqual(after(60, {}), [])
})

test('what was open before Kage started to watch is not told again', () => {
  const cards = [{ id: 'old', key: 'dm' }], after = watch({ ...NOTHING, cards })
  assert.deepEqual(after(60, { cards }), [])
})

test('work of half a minute or more tells the phone when it ends, and a short answer does not', () => {
  const long = watch()
  long(10, { threads: [chat('working', { replyAt: 5 })] })
  long(30, { threads: [chat('working', { replyAt: 5 })] })
  assert.deepEqual(long(10, { threads: [chat('quiet', { replyAt: 90 })] }), ['Kage finished a task -> mac:1'])
  assert.deepEqual(long(10, { threads: [chat('quiet', { replyAt: 90 })] }), [])
  const short = watch()
  short(10, { threads: [chat('working')] })
  assert.deepEqual(short(10, { threads: [chat('quiet', { replyAt: 90 })] }), [])
})

test('work that ended with no new words says nothing, and work that failed always does', () => {
  const silent = watch()
  silent(10, { threads: [chat('working', { replyAt: 5 })] })
  assert.deepEqual(silent(60, { threads: [chat('quiet', { replyAt: 5 })] }), [])
  const failed = watch()
  failed(10, { threads: [chat('working')] })
  assert.deepEqual(failed(10, { threads: [chat('quiet', { failed: true })] }), ['Kage stopped on a failed step -> mac:1'])
})

test('a finished Slack thread stays in Slack, and a failed one or a question in it still reaches the phone', () => {
  const slack = { key: 'C0TEST:1.1', connector: 'slack' }, after = watch()
  after(10, { threads: [chat('working', slack)] })
  assert.deepEqual(after(60, { threads: [chat('quiet', { ...slack, replyAt: 90 })] }), [])
  after(10, { threads: [chat('working', slack)] })
  assert.deepEqual(after(60, { threads: [chat('quiet', { ...slack, failed: true })] }), ['Kage stopped on a failed step -> C0TEST:1.1'])
})

test('a muted chat stays quiet', () => {
  const after = watch(), threads = [chat('working', { muted: true })], cards = [{ id: 'c1', key: 'mac:1' }]
  after(10, { threads, cards })
  assert.deepEqual(after(60, { threads: [chat('quiet', { muted: true, replyAt: 90 })], cards }), [])
})

test('a chat that ended because it asks something tells only the question', () => {
  const after = watch()
  after(10, { threads: [chat('working')] })
  const asks = { threads: [chat('asking', { replyAt: 90 })], cards: [{ id: 'c1', key: 'mac:1' }] }
  assert.deepEqual(after(60, asks), [])
  assert.deepEqual(after(30, asks), ['Kage needs your yes -> mac:1'])
})

test('a message from the direct chat with Kage opens the main chat', () => {
  const after = watch(), waiting = [{ when: 'x', thread: 'D0TEST:' }]
  after(10, { waiting })
  assert.deepEqual(after(30, { waiting }), ['Kage has a question -> dm'])
})

test('a card that one look missed is not told twice', () => {
  const after = watch(), cards = [{ id: 'c1', key: 'mac:1' }]
  after(10, { cards })
  assert.equal(after(30, { cards }).length, 1)
  after(10, {})
  after(10, { cards })
  assert.deepEqual(after(30, { cards }), [])
})

test('a card told before the computer slept is not told again when it wakes', () => {
  const after = watch(), cards = [{ id: 'c1', key: 'mac:1' }]
  after(10, { cards })
  assert.equal(after(30, { cards }).length, 1)
  after(8 * 3600, { cards })
  assert.deepEqual(after(30, { cards }), [])
})

test('work that ended while nobody looked, such as with phones off, is old news', () => {
  const after = watch()
  after(10, { threads: [chat('working', { replyAt: 5 })] })
  assert.deepEqual(after(24 * 3600, { threads: [chat('quiet', { replyAt: 90 })] }), [])
})

test('an answer reaches the phone while other work still runs, and so does the word that comes when that work ends', () => {
  const after = watch(), told = ['Kage finished a task -> mac:1']
  after(10, { threads: [chat('working', { replyAt: 5 })] })
  assert.deepEqual(after(60, { threads: [chat('watching', { replyAt: 60 })] }), told)
  assert.deepEqual(after(60, { threads: [chat('watching', { replyAt: 60 })] }), [])
  assert.deepEqual(after(10, { threads: [chat('working', { replyAt: 60 })] }), [])
  assert.deepEqual(after(10, { threads: [chat('quiet', { replyAt: 150 })] }), told)
})

test('a turn that only started background work, or a session that was closed, says nothing', () => {
  const after = watch()
  after(10, { threads: [chat('working', { replyAt: 5 })] })
  assert.deepEqual(after(60, { threads: [chat('watching', { replyAt: 5 })] }), [])
  assert.deepEqual(after(60, { threads: [chat('closed', { replyAt: 180 })] }), [])
})

test('work that stopped to ask still counts from its start, and the question itself is not its result', () => {
  const after = watch(), working = (replyAt: number) => ({ threads: [chat('working', { replyAt })] })
  after(10, working(5))
  after(25, { threads: [chat('asking', { replyAt: 30 })] })
  after(10, working(30))
  assert.deepEqual(after(10, { threads: [chat('quiet', { replyAt: 50 })] }), ['Kage finished a task -> mac:1'])
  after(10, working(50))
  after(40, { threads: [chat('asking', { replyAt: 95 })] })
  assert.deepEqual(after(10, { threads: [chat('quiet', { replyAt: 95 })] }), [])
})

test('a chat that stays as it is tells the phone at most once, in every state', () => {
  for (const state of ['asking', 'working', 'starting', 'watching', 'queued', 'held', 'quiet', 'closed']) for (const failed of [true, false]) {
    const after = watch(), same = { threads: [chat(state, { failed, replyAt: 90 })] }
    after(10, { threads: [chat('working', { replyAt: 5 })] })
    const told = Array.from({ length: 30 }, () => after(10, same)).flat()
    assert.ok(told.length <= 1, `${state}, failed ${failed}: ${told.length}`)
  }
})

test('a chat that waits for you is never called finished, whatever its state says', () => {
  const card = { cards: [{ id: 'c1', key: 'mac:1' }] }, question = { waiting: [{ when: 'x', thread: 'mac:1' }] }
  for (const [open, title] of [[card, 'Kage needs your yes'], [question, 'Kage has a question']] as const) {
    const after = watch(), quiet = (replyAt: number) => ({ threads: [chat('quiet', { replyAt })] })
    after(10, { threads: [chat('working', { replyAt: 5 })] })
    assert.deepEqual(after(40, { ...quiet(50), ...open }), [])
    assert.deepEqual(after(30, { ...quiet(50), ...open }), [`${title} -> mac:1`])
    assert.deepEqual(after(10, quiet(50)), [])
  }
})

test('one failed step is told once, also after the chat woke up and wrote nothing, and the next one is told again', () => {
  const after = watch(), failed = (state: string, replyAt: number) => ({ threads: [chat(state, { failed: true, replyAt })] }), told = ['Kage stopped on a failed step -> mac:1']
  after(10, { threads: [chat('working', { replyAt: 5 })] })
  assert.deepEqual(after(10, failed('watching', 20)), told)
  after(10, failed('working', 20))
  assert.deepEqual(after(10, failed('watching', 20)), [])
  after(10, { threads: [chat('working', { replyAt: 60 })] })
  assert.deepEqual(after(10, failed('closed', 70)), told)
})

test('the phone names the question, command and chat, and shows the start of the reply', () => {
  const key = 'mac:fern', after = watch()
  const asks = { waiting: [{ thread: key, when: 'noon', what: 'Plant now?' }], cards: [{ id: 'leaf', key, tool: 'Bash', title: 'git push origin mint', preview: 'git push origin mint' }] }
  after(1, asks)
  assert.deepEqual(after(20, asks), ['Kage has a question: Plant now? -> mac:fern', 'Kage needs your yes: run git push -> mac:fern'])
  const started = phoneAlerts(undefined, { ...NOTHING, threads: [chat('working')] }, 0).next
  const ended = (over: object) => phonePlan(phoneAlerts(started, { ...NOTHING, threads: [chat('quiet', { topic: 'Grow herbs', replyAt: 5, ...over })] }, 31000).send[0]!)
  assert.equal(ended({ failed: true }).title, 'Kage stopped: Grow herbs')
  const done = ended({ title: 'Mint', preview: 'Planted\n**mint**' })
  assert.deepEqual([done.title, done.body], ['Kage finished: Mint', 'Planted mint'])
})

test('a card alert says what a command does or which program it runs, never what was typed after it', () => {
  const says = (preview: string, title = preview) => cardRequest({ id: 'leaf', key: 'mac:fern', tool: 'Bash', title, preview })
  for (const [command, safe] of [
    ['git push --force origin main', 'Run git push'], ['docker login -p fernpass', 'Run docker login'], ['/usr/bin/curl -su a:fernpass https://fern.test', 'Run curl'],
    ['PGPASSWORD=fernpass psql garden', 'Run psql'], ['sudo -u fern systemctl restart garden', 'Run a command'], ['sudo systemctl restart garden', 'Run systemctl restart'],
    ['TOKEN="fern pass" run job', 'Run a command'], ['redis-cli -a fernpass', 'Run redis-cli'], ['echo fernpass | docker login', 'Run echo'], ['git fernpass!', 'Run git'],
    ['"fern pass"', 'Run a command'], ['', 'Run a command'],
  ] as const) {
    assert.equal(says(command), safe, command)
    assert.equal(says(command, '  '), safe, command)
  }
  assert.equal(says('curl -d \'{"password":"fernpass"}\' https://fern.test', 'Sign in to the garden'), 'Sign in to the garden')
  assert.equal(cardRequest({ id: 'leaf', key: 'mac:fern', tool: 'WebFetch', title: '', preview: 'url: https://fern.test?key=fernpass' }), 'Use WebFetch')
})
