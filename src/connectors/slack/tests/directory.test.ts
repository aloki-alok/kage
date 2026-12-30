import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { WebClient } from '@slack/web-api'
import { slackDirectory } from '../directory.ts'

const PAGE = 200
function thread(count: number, failFrom = Infinity) {
  const whole = Array.from({ length: count }, (_, i) => ({ user: 'U0TEST1', ts: `${i + 1}.000`, text: `message ${i + 1}.` }))
  let calls = 0
  const replies = async ({ cursor, oldest }: { cursor?: string; oldest?: string }) => {
    calls++
    const all = whole.filter((m, i) => i === 0 || !oldest || Number(m.ts) > Number(oldest)), from = Number(cursor ?? 0)
    if (from >= failFrom) throw new Error('ratelimited')
    return { messages: [...from ? [all[0]!] : [], ...all.slice(from, from + PAGE)], response_metadata: { next_cursor: from + PAGE < all.length ? String(from + PAGE) : '' } }
  }
  const user = { conversations: { replies }, users: { info: async () => ({ user: { real_name: 'Sam' } }) } } as unknown as WebClient
  const dir = slackDirectory(user, { owner: 'U0OWNER', bot: 'U0BOT', botDm: 'DB' } as Parameters<typeof slackDirectory>[1], 'Kage')
  const ask = { channel: 'C0TEST1', ts: `${count}.000`, thread_ts: '1.000' } as Parameters<typeof dir.contextOf>[0]
  return { read: (required = false, since?: string) => dir.contextOf(ask, required, since), calls: () => calls }
}

test('a long thread is read to its end: the first message and the newest ones are kept, and the gap is named', async () => {
  const t = thread(450), { text } = await t.read()
  assert.equal(t.calls(), 3)
  assert.match(text, /message 1\./)
  assert.match(text, /message 449\./)
  assert.doesNotMatch(text, /message 100\./)
  assert.match(text, /250 messages before the next one are left out/)
})

test('a short thread takes one call and leaves nothing out', async () => {
  const t = thread(5), { text } = await t.read()
  assert.equal(t.calls(), 1)
  assert.match(text, /message 1\.[\s\S]*message 4\./)
  assert.doesNotMatch(text, /left out/)
})

test('a page that fails says the newest messages are missing, and a reader that needs them all is refused', async () => {
  const { text } = await thread(450, 200).read()
  assert.match(text, /message 1\.[\s\S]*newest messages of this thread could not be read/)
  assert.match((await thread(650, 400).read()).text, /message 1\./)
  await assert.rejects(thread(450, 200).read(true), /unavailable/)
})

test('a thread that could not be read at all says so', async () => {
  assert.match((await thread(5, 0).read()).text, /could not be read\. Read the thread before you rely on it/)
  await assert.rejects(thread(5, 0).read(true), /unavailable/)
})

test('a channel message whose history could not be read says so too', async () => {
  const user = { conversations: { history: async () => { throw new Error('ratelimited') } }, users: { info: async () => ({ user: { real_name: 'Sam' } }) } } as unknown as WebClient
  const dir = slackDirectory(user, { owner: 'U0OWNER', bot: 'U0BOT', botDm: 'DB' } as Parameters<typeof slackDirectory>[1], 'Kage')
  const look = (required: boolean) => dir.contextOf({ channel: 'C1', ts: '9.000' } as Parameters<typeof dir.contextOf>[0], required)
  assert.match((await look(false)).text, /newest messages of this thread could not be read\. Read the thread before you rely on it/)
  await assert.rejects(look(true), /unavailable/)
})

test('a later look reads only what is new, and names a gap where it is', async () => {
  const few = thread(450), { text } = await few.read(false, '440.000')
  assert.equal(few.calls(), 1)
  assert.doesNotMatch(text, /message (1|440)\.|left out/)
  assert.match(text, /message 441\.[\s\S]*message 449\./)
  const many = (await thread(700).read(false, '100.000')).text
  assert.ok(many.indexOf('left out') < many.indexOf('message 502.'), many.slice(0, 300))
})

const MINUTE = 60_000
const ids = { owner: 'U0OWNER', bot: 'U0BOT', botDm: 'DB' } as Parameters<typeof slackDirectory>[1]

test('a name Slack could not give is asked for again later, not on every message, and then kept', async t => {
  t.mock.timers.enable({ apis: ['Date'] })
  let calls = 0, down = true
  const info = async () => { calls++; if (down) throw new Error('ratelimited'); return { user: { real_name: 'Sam' } } }
  const dir = slackDirectory({ users: { info } } as unknown as WebClient, ids, 'Kage')
  assert.deepEqual([await dir.nameOf('U0TEST1'), await dir.nameOf('U0TEST1'), calls], ['U0TEST1', 'U0TEST1', 1])
  down = false
  t.mock.timers.tick(10 * MINUTE)
  assert.deepEqual([await dir.nameOf('U0TEST1'), calls], ['Sam', 2])
  t.mock.timers.tick(60 * MINUTE)
  assert.deepEqual([await dir.nameOf('U0TEST1'), calls, dir.nameMap()], ['Sam', 2, { U0TEST1: 'Sam' }])
})

test('a group DM named while a lookup failed gets its real name later', async t => {
  t.mock.timers.enable({ apis: ['Date'] })
  let asked = 0, listDown = true, nameDown = true
  const conversations = {
    info: async () => ({ channel: { is_mpim: true } }),
    members: async () => { asked++; if (listDown) throw new Error('ratelimited'); return { members: ['U0TEST1'] } },
  }
  const info = async () => { if (nameDown) throw new Error('ratelimited'); return { user: { real_name: 'Sam Doe' } } }
  const dir = slackDirectory({ conversations, users: { info } } as unknown as WebClient, ids, 'Kage')
  assert.deepEqual([await dir.placeOf('G0TEST1'), await dir.placeOf('G0TEST1'), asked], ['group DM', 'group DM', 1])
  listDown = false
  t.mock.timers.tick(10 * MINUTE)
  assert.equal(await dir.placeOf('G0TEST1'), 'group DM: U0TEST1')
  nameDown = false
  t.mock.timers.tick(10 * MINUTE)
  assert.equal(await dir.placeOf('G0TEST1'), 'group DM: Sam')
  t.mock.timers.tick(60 * MINUTE)
  assert.deepEqual([await dir.placeOf('G0TEST1'), asked], ['group DM: Sam', 3])
})

test('a lookup that fails never replaces a name a lookup at the same time got', async () => {
  let asked = 0, listed = 0
  const conversations = {
    info: async () => ({ channel: { is_mpim: true } }),
    members: async () => { if (listed++) { await new Promise(r => setImmediate(r)); throw new Error('ratelimited') } return { members: ['U0TEST2'] } },
  }
  const info = async ({ user }: { user: string }) => {
    if (user === 'U0TEST1' && asked++) { await new Promise(r => setImmediate(r)); throw new Error('ratelimited') }
    return { user: { real_name: 'Sam' } }
  }
  const dir = slackDirectory({ conversations, users: { info } } as unknown as WebClient, ids, 'Kage')
  await Promise.all([dir.nameOf('U0TEST1'), dir.nameOf('U0TEST1')])
  assert.equal(await dir.nameOf('U0TEST1'), 'Sam')
  await Promise.all([dir.placeOf('G0TEST1'), dir.placeOf('G0TEST1')])
  assert.equal(await dir.placeOf('G0TEST1'), 'group DM: Sam')
})
