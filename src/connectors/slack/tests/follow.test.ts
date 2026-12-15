import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectSlack } from '../connect.ts'
import { senderOf } from '../../../core/gate.ts'
import { sessionKey, type Conversation } from '../../../core/conversations.ts'
import { MAX_TAKEN } from '../../../core/follow.ts'
import type { Task } from '../../../core/task.ts'

type Sent = { by: 'bot' | 'owner'; channel: string; text: string }
type Post = { channel?: string; ts?: string; thread_ts?: string; user?: string; text?: string; app_id?: string; client_msg_id?: string; channel_type?: string; files?: { id: string; name: string; url_private_download: string; size: number }[] }

async function rig(o: { guard?: (g: { system: string; prompt: string }) => Promise<string>; delivery?: string; kagelets?: { name: string; people: string[] }[] } = {}) {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_800_000_000_000 })
  const dir = mkdtempSync(join(tmpdir(), 'kage-follow-'))
  const sent: Sent[] = [], tasks: { key: string; task: Task }[] = [], reactions: string[] = [], asks: string[] = []
  const state: Record<string, unknown> = {}
  const client = (by: 'bot' | 'owner') => ({
    auth: { test: async () => ({ team_id: 'TTEST', user_id: by === 'bot' ? 'UBOT1' : 'UTEST1', user: by }) },
    conversations: {
      open: async () => ({ channel: { id: 'DTEST' } }),
      history: async () => ({ messages: [] }),
      replies: async () => ({ messages: [{ user: 'UTEST1', ts: '7.7', text: 'can we meet this week?' }] }),
      info: async ({ channel }: { channel: string }) => ({ channel: channel.startsWith('D') ? { is_im: true, user: 'UGUEST1' } : { name: 'test' } }),
    },
    chat: { getPermalink: async () => ({ permalink: 'https://test.invalid/p' }), postMessage: async (m: { channel: string; text: string }) => { sent.push({ by, channel: m.channel, text: m.text }); return { ok: true, ts: '9.9' } } },
    users: { info: async ({ user }: { user: string }) => ({ user: { real_name: user === 'UTEST1' ? 'Sam Test' : 'Gale Guest' } }) },
    reactions: { add: async (r: { name: string }) => { reactions.push(r.name); return { ok: true } }, remove: async () => ({ ok: true }) },
  })
  const connect = () => connectSlack({
    dir, appToken: 'test', userToken: 'test', bot: client('bot') as never, user: client('owner') as never,
    name: 'kage', title: 'Kage', teammates: ['UTEST2'], apps: [],
    follow: { model: 'test', saved: { load: n => state[n], save: (n, v) => { state[n] = structuredClone(v) } }, guard: o.guard ?? (async () => 'SEND') },
    hub: { posted: () => '', handled: () => {}, heard: () => {}, noted: () => {}, ownerWrote: () => {}, kageletsIn: () => o.kagelets ?? [], kageletAsk: (_chat: string, _thread: string, name: string) => { asks.push(name) }, deliver: (c: Conversation, task: Task) => { tasks.push({ key: sessionKey(c), task }); return o.delivery ?? 'sent' } } as never,
  })
  let slack = await connect(), n = 0
  const follow = () => { if (!slack.follow) throw new Error('the connector has no follow'); return slack.follow }
  return {
    sent, tasks, reactions, asks, follow,
    restart: async () => { slack = await connect() },
    say: (m: Post) => slack.replay(`s${++n}`, JSON.stringify({ type: 'message', channel: 'C0TEST1', channel_type: 'channel', ts: `8.${n}`, thread_ts: '7.7', user: 'UGUEST1', client_msg_id: `m${n}`, text: 'is Friday fine?', ...m })),
    told: () => sent.filter(s => s.channel === 'DTEST').map(s => s.text),
    thread: () => follow().set({ channel: 'C0TEST1', thread: '7.7', brief: 'agree a time this week' }),
    chat: () => follow().set({ channel: 'D0TEST2', brief: 'agree a time this week' }),
    end: () => { mock.timers.reset(); rmSync(dir, { recursive: true, force: true }) },
  }
}

const settled = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)) }

test('an untagged message from someone off the team reaches the session as a guest, with no reaction', async () => {
  const r = await rig()
  try {
    assert.equal((await r.thread()).isError, undefined)
    await r.say({})
    assert.equal(r.tasks.length, 1)
    const { key, task } = r.tasks[0]!
    assert.equal(key, 'C0TEST1:7.7')
    assert.equal(senderOf(task), 'guest')
    assert.equal(task.asOwner, 'thread')
    assert.equal(task.origin.ts, '')
    assert.match(task.content, /is Friday fine\?/)
    assert.match(task.content, /agree a time this week/)
    assert.match(task.content, /can we meet this week\?/)
    assert.deepEqual(r.reactions, [])
  } finally { r.end() }
})

test("a teammate's file is downloaded for the session, a guest's file never is", async () => {
  const r = await rig()
  const fetched = mock.method(globalThis, 'fetch', async () => new Response('test'))
  try {
    await r.thread()
    const files = [{ id: 'F0TEST1', name: 'plan.txt', url_private_download: 'https://files.slack.com/plan.txt', size: 4 }]
    await r.say({ files })
    assert.equal(fetched.mock.callCount(), 0)
    await r.say({ user: 'UTEST2', files })
    assert.equal(fetched.mock.callCount(), 1)
  } finally { fetched.mock.restore(); r.end() }
})

test('a listed teammate there runs at the teammate trust, tagged or not', async () => {
  const r = await rig()
  try {
    await r.thread()
    await r.say({ user: 'UTEST2' })
    await r.say({ user: 'UTEST2', text: '<@UBOT1> is Friday fine?' })
    assert.deepEqual(r.tasks.map(t => [senderOf(t.task), t.task.asOwner]), [['teammate', 'thread'], ['teammate', 'thread']])
    assert.deepEqual(r.reactions, [])
  } finally { r.end() }
})

test('a message outside the followed thread starts nothing', async () => {
  const r = await rig()
  try {
    await r.thread()
    await r.say({ thread_ts: '6.6' })
    await r.say({ channel: 'C0TEST9' })
    assert.equal(r.tasks.length, 0)
  } finally { r.end() }
})

test('in a followed DM the open chat is one conversation, and a thread in it is its own', async () => {
  const r = await rig()
  try {
    assert.equal((await r.chat()).isError, undefined)
    await r.say({ channel: 'D0TEST2', channel_type: 'im', thread_ts: undefined })
    await r.say({ channel: 'D0TEST2', channel_type: 'im', thread_ts: undefined, text: 'or Monday?' })
    await r.say({ channel: 'D0TEST2', channel_type: 'im', thread_ts: '8.1' })
    const [one, two, three] = r.tasks
    assert.equal(one!.key, two!.key)
    assert.notEqual(one!.key, three!.key)
    assert.deepEqual(r.tasks.map(t => t.task.asOwner), ['chat', 'chat', 'thread'])
  } finally { r.end() }
})

test("a whole channel and Kage's own DM are refused", async () => {
  const r = await rig()
  try {
    assert.equal((await r.follow().set({ channel: 'C0TEST1', brief: 'x' })).isError, true)
    assert.equal((await r.follow().set({ channel: 'DTEST', thread: '7.7', brief: 'x' })).isError, true)
    await r.say({ thread_ts: undefined })
    assert.equal(r.tasks.length, 0)
  } finally { r.end() }
})

test('the owner typing there takes over, and the owner is told once', async () => {
  const r = await rig()
  try {
    await r.thread()
    await r.say({ user: 'UTEST1', text: 'I have it from here' })
    await r.say({})
    assert.equal(r.tasks.length, 0)
    assert.equal(r.told().length, 1)
    assert.match(r.told()[0]!, /you wrote there/)
  } finally { r.end() }
})

test('it ends after the last message it may take, and after the time given, and says so each time', async () => {
  const r = await rig()
  try {
    await r.thread()
    for (let i = 0; i < MAX_TAKEN + 2; i++) await r.say({})
    assert.equal(r.tasks.length, MAX_TAKEN)
    assert.equal(r.told().length, 1)
    await r.follow().set({ channel: 'C0TEST1', thread: '7.7', brief: 'agree a time', minutes: 1 })
    mock.timers.tick(90_000)
    await settled()
    assert.equal(r.told().length, 2)
    await r.say({})
    assert.equal(r.tasks.length, MAX_TAKEN)
  } finally { r.end() }
})

test('a restart keeps the follow, and the owner can stop it', async () => {
  const r = await rig()
  try {
    await r.thread()
    await r.restart()
    await r.say({})
    assert.equal(r.tasks.length, 1)
    assert.equal(r.follow().stop({ channel: 'C0TEST1', thread: '7.7' }).isError, undefined)
    await r.say({})
    assert.equal(r.tasks.length, 1)
    assert.equal(r.told().length, 0)
    assert.equal(r.follow().stop({ channel: 'C0TEST1', thread: '7.7' }).isError, true)
  } finally { r.end() }
})

test('a reply goes out only when the guard says SEND', async () => {
  for (const [guard, want] of [
    [async () => 'SEND', undefined],
    [async () => 'HOLD: promises a price', /promises a price/],
    [async () => 'Looks fine to me', /Looks fine/],
    [async () => { throw new Error('no claude') }, /guard/],
  ] as const) {
    const r = await rig({ guard })
    try {
      await r.thread()
      await r.say({})
      const why = await r.follow().clear(r.tasks[0]!.task, 'Friday works.')
      if (!want) assert.equal(why, undefined)
      else {
        assert.match(String(why), want)
        assert.equal(r.told().length, 1)
        assert.match(r.told()[0]!, /Friday works\./)
      }
    } finally { r.end() }
  }
})

test('a secret is held before the guard reads it', async () => {
  const r = await rig({ guard: async () => assert.fail('the guard must not read a secret') })
  try {
    await r.thread()
    await r.say({})
    assert.match(String(await r.follow().clear(r.tasks[0]!.task, `the key is ${'xox'}b-${'1'.repeat(12)}-${'a'.repeat(24)}`)), /key or secret/)
  } finally { r.end() }
})

test('an owner who takes over while the guard reads stops that reply', async () => {
  const gate = Promise.withResolvers<string>()
  const r = await rig({ guard: () => gate.promise })
  try {
    await r.thread()
    await r.say({})
    const cleared = r.follow().clear(r.tasks[0]!.task, 'Friday works.')
    await r.say({ user: 'UTEST1', text: 'I have it from here' })
    gate.resolve('SEND')
    assert.match(String(await cleared), /no longer/)
  } finally { r.end() }
})

test('the follow is live until the owner takes over', async () => {
  const r = await rig()
  try {
    await r.thread()
    await r.say({})
    const { task } = r.tasks[0]!
    assert.equal(r.follow().live(task), true)
    await r.say({ user: 'UTEST1', text: 'I have it from here' })
    assert.equal(r.follow().live(task), false)
  } finally { r.end() }
})

test('a question for a kagelet in a followed thread still goes to the kagelet', async () => {
  const r = await rig({ kagelets: [{ name: 'fude', people: ['UGUEST1'] }] })
  try {
    await r.thread()
    await r.say({ text: '<@UBOT1> draft one on pricing' })
    assert.deepEqual([r.asks, r.tasks.length], [['fude'], 0])
    await r.say({})
    assert.equal(r.tasks.length, 1)
  } finally { r.end() }
})

test('a message that reached no session is told to the owner, never marked in the place', async () => {
  const r = await rig({ delivery: 'failed' })
  try {
    await r.thread()
    await r.say({})
    assert.equal(r.told().length, 1)
    assert.deepEqual(r.reactions, [])
  } finally { r.end() }
})
