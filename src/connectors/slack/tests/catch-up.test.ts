import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { SocketModeClient } from '@slack/socket-mode'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectSlack } from '../connect.ts'
import { openStore } from '../../../runtime/store.ts'
import type { Task } from '../../../core/task.ts'
import type { Conversation } from '../../../core/conversations.ts'

const NOW = Date.parse('2026-01-05T12:00:00Z')
const MINUTE = 60_000
const at = (minutesAgo: number) => ((NOW - minutesAgo * MINUTE) / 1000).toFixed(6)
const link = (channel: string, ts: string) => `https://test.example/${channel}/${ts}`
const newer = (ts: string, oldest?: string) => !oldest || Number(ts) > Number(oldest)
const settle = async () => { for (let i = 0; i < 100; i++) await new Promise(r => setImmediate(r)) }

type Message = { channel: string; ts: string; user: string; text: string; thread_ts?: string; client_msg_id?: string; app_id?: string; latest_reply?: string; buried?: true; mpim?: true }
const said = (channel: string, minutesAgo: number, text: string, extra: Partial<Message> = {}): Message =>
  ({ channel, ts: at(minutesAgo), user: 'UOWNER', text, client_msg_id: `m${minutesAgo}${channel}`, ...extra })

type Failing = { history?: string; search?: string; replies?: string; network?: boolean }

function fakeSlack() {
  const slack: Message[] = [], notices: string[] = [], calls: string[] = [], failing: Failing = {}
  let held: Promise<void> | undefined
  const hold = () => { let release = () => {}; held = new Promise(r => { release = () => { held = undefined; r() } }); return () => release() }
  const refuse = (code?: string) => { if (code) throw Object.assign(new Error(code), { data: { error: code } }) }
  const inThread = (m: Message) => !!m.thread_ts && m.thread_ts !== m.ts
  const conversations = {
    open: async () => ({ channel: { id: 'DTEST' } }),
    info: async () => ({ channel: { name: 'general' } }),
    history: async (a: { channel: string; latest?: string }) => {
      calls.push('history')
      refuse(failing.history)
      if (failing.network) throw new Error('socket hang up')
      await held
      return { messages: slack.filter(m => m.channel === a.channel && !inThread(m) && !m.buried && !a.latest).sort((x, y) => Number(y.ts) - Number(x.ts)) }
    },
    replies: async (a: { channel: string; ts: string; oldest?: string }) => {
      calls.push('replies')
      refuse(failing.replies)
      return { messages: slack.filter(m => m.channel === a.channel && (m.ts === a.ts || m.thread_ts === a.ts) && (m.ts === a.ts || newer(m.ts, a.oldest) || m.ts === a.oldest)).sort((x, y) => Number(x.ts) - Number(y.ts)) }
    },
  }
  const search = { messages: async () => {
    calls.push('search')
    refuse(failing.search)
    return { messages: { matches: slack.filter(m => m.text.includes('<@UBOT>')).sort((x, y) => Number(y.ts) - Number(x.ts))
      .map(m => ({ ts: m.ts, user: m.user, channel: { id: m.channel, ...(m.mpim && { is_mpim: true }) }, permalink: `${link(m.channel, m.ts)}${m.thread_ts ? `?thread_ts=${m.thread_ts}` : ''}` })), paging: { pages: 1 } } }
  } }
  const client = (me: string) => ({
    auth: { test: async () => ({ team_id: 'TTEST', user_id: me }) },
    conversations, search,
    users: { info: async () => ({ user: { real_name: 'Sam Test' } }) },
    reactions: { add: async () => ({ ok: true }), remove: async () => ({ ok: true }) },
    chat: {
      getPermalink: async (a: { channel: string; message_ts: string }) => ({ permalink: link(a.channel, a.message_ts) }),
      postMessage: async (a: { text: string }) => { notices.push(a.text); return { ok: true } },
    },
  })
  const count = (call: string) => calls.filter(c => c === call).length
  return { slack, notices, calls, failing, hold, count, client }
}

function fakeHub(store: ReturnType<typeof openStore>) {
  const delivered: Task[] = [], verdicts: string[] = [], places: Conversation[] = [], sessions: string[] = [], answered: string[] = []
  const hub = {
    deliver: (c: Conversation, task: Task) => { places.push(c); delivered.push(task); return 'sent' },
    sessionThreads: () => sessions,
    take: (source: string, connector: string, payload: string | null) => store.take(source, connector, payload, Date.now()),
    handled: (source: string) => store.handled(source),
    has: (source: string) => store.has(source),
    posted: () => '',
    ownerAnswered: (chat: string, thread: string) => { answered.push(`${chat}:${thread}`) },
    verdict: (id: string) => { verdicts.push(id); return true },
    stop: () => { verdicts.push('stop'); return 'stopped' },
    threadVerdict: (_c: string, _t: string, text: string) => { if (!/yes|go ahead/.test(text)) return undefined; verdicts.push('thread'); return 'allow' },
  }
  return { hub, delivered, verdicts, places, sessions, answered }
}

function world(t: TestContext) {
  t.mock.method(SocketModeClient.prototype, 'start', async () => ({}) as never)
  t.mock.method(SocketModeClient.prototype, 'disconnect', async () => {})
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: NOW })
  const dir = mkdtempSync(join(tmpdir(), 'kage-catch-up-'))
  const store = openStore(join(dir, 'kage.db'))
  t.after(() => { mock.timers.reset(); rmSync(dir, { recursive: true, force: true }) })
  const slack = fakeSlack(), hub = fakeHub(store)
  const start = async () => {
    const link = await connectSlack({ dir, appToken: 'test', userToken: 'test', bot: slack.client('UBOT') as never, user: slack.client('UOWNER') as never,
      name: 'kage', title: 'Kage', teammates: ['UMATE'], apps: [], hub: hub.hub as never, saved: store })
    const emit = async (name: string, delivery?: object) => { (link.transport as unknown as { emit(n: string, d?: object): void }).emit(name, delivery); await settle() }
    await emit('connected')
    return { emit, stop: () => emit('disconnected'), reconnect: async () => { await emit('disconnected'); await emit('connected') } }
  }
  const pass = async (minutes: number) => { for (let i = 0; i < minutes; i++) { mock.timers.tick(MINUTE); await settle() } }
  const wasUp = async (minutesAgo: number) => { mock.timers.setTime(NOW - minutesAgo * MINUTE); await (await start()).stop(); mock.timers.setTime(NOW) }
  return { ...slack, ...hub, start, pass, wasUp }
}

const tsOf = (tasks: Task[]) => tasks.map(t => t.origin.ts).sort()

test('a DM and a thread mention sent while the hub was down are each delivered once, across restarts and a late redelivery', async t => {
  const w = world(t)
  await w.wasUp(30)
  const dm = said('DTEST', 10, 'check the build')
  const root = said('CTEST1', 50, 'release talk')
  const mention = said('CTEST1', 9, '<@UBOT> what changed', { thread_ts: root.ts })
  w.slack.push(dm, root, mention)

  const hub = await w.start()
  assert.deepEqual(tsOf(w.delivered), [dm.ts, mention.ts].sort())
  assert.match(w.delivered[0]!.content, /while Kage was not connected/)
  await hub.emit('message', { event: { ...dm, type: 'message' }, ack: async () => {} })
  await w.start()
  await w.start()
  assert.equal(w.delivered.length, 2)
  assert.deepEqual(w.notices, [])
})

test('a message too old to act on is not delivered, and the owner hears of it once, with its link', async t => {
  const w = world(t)
  await w.wasUp(900)
  const dm = said('DTEST', 800, 'merge it')
  const mention = said('CTEST1', 180, '<@UBOT> deploy this')
  w.slack.push(dm, mention)

  await w.start()
  await w.start()
  assert.deepEqual(w.delivered, [])
  assert.equal(w.notices.length, 1)
  assert.ok(w.notices[0]!.includes(link('DTEST', dm.ts)) && w.notices[0]!.includes(link('CTEST1', mention.ts)))
})

test('the owner\'s own DM from earlier the same day still runs, and an old one asks before a one-way step', async t => {
  const w = world(t)
  await w.wasUp(300)
  const old = said('DTEST', 200, 'look into this'), fresh = said('DTEST', 10, 'check the build')
  w.slack.push(old, fresh)
  await w.start()
  assert.deepEqual([tsOf(w.delivered), w.notices], [[old.ts, fresh.ts].sort(), []])
  const said1 = (ts: string) => w.delivered.find(d => d.origin.ts === ts)!.content
  assert.match(said1(old.ts), /ask before a one-way step/)
  assert.doesNotMatch(said1(fresh.ts), /ask before a one-way step/)
})

test('a stop the owner sent while Kage was off also holds back what they asked before it', async t => {
  const w = world(t)
  await w.wasUp(300)
  const order = said('DTEST', 200, 'deploy it'), stop = said('DTEST', 45, 'stop'), after = said('DTEST', 40, 'check the build')
  const elsewhere = said('CTEST1', 50, '<@UBOT> look at the logs'), stopHere = said('DTEST', 5, 'stop please go on with the logs')
  w.slack.push(order, stop, after, elsewhere, stopHere)
  await w.start()
  assert.deepEqual(tsOf(w.delivered), [after.ts, elsewhere.ts, stopHere.ts].sort())
  assert.equal(w.notices.length, 1)
  for (const m of [order, stop]) assert.ok(w.notices[0]!.includes(link('DTEST', m.ts)))
})

test('a recovered yes or stop answers nothing: the owner is told instead', async t => {
  const w = world(t)
  await w.wasUp(30)
  const card = said('DTEST', 60, 'Approve? (abcde)', { user: 'UBOT', latest_reply: at(8) })
  const yes = said('DTEST', 8, 'yes', { thread_ts: card.ts })
  const tagged = said('CTEST1', 7, '<@UBOT> go ahead', { thread_ts: at(60) })
  const stop = said('CTEST1', 6, '<@UBOT> stop')
  w.slack.push(card, yes, tagged, stop)

  await w.start()
  assert.deepEqual([w.delivered, w.verdicts], [[], []])
  assert.equal(w.notices.length, 1)
  for (const m of [yes, tagged, stop]) assert.ok(w.notices[0]!.includes(link(m.channel, m.ts)))
})

test('after the Mac sleeps, the next tick finds what arrived, even before the socket notices it dropped', async t => {
  const w = world(t)
  await w.start()
  await w.pass(3)
  mock.timers.setTime(NOW + 30 * MINUTE)
  const dm = said('DTEST', -20, 'are you there')
  w.slack.push(dm)
  await w.pass(1)
  assert.deepEqual(tsOf(w.delivered), [dm.ts])
})

test('a reconnect after a dropped socket finds what arrived, and the first start ever reads nothing', async t => {
  const w = world(t)
  w.slack.push(said('DTEST', 10, 'from before Kage kept track'))
  const hub = await w.start()
  assert.deepEqual([w.delivered, w.calls], [[], []])
  await hub.emit('disconnected')
  const dm = said('DTEST', -5, 'sent in the gap')
  w.slack.push(dm)
  await w.pass(10)
  assert.deepEqual(w.delivered, [])
  await hub.emit('connected')
  assert.deepEqual(tsOf(w.delivered), [dm.ts])
})

test('a message the hub already heard is neither run again nor listed', async t => {
  const w = world(t)
  const hub = await w.start()
  await w.pass(3)
  const yes = said('DTEST', -2, 'yes')
  w.slack.push(yes)
  await hub.emit('message', { event: { ...yes, type: 'message', channel_type: 'im' }, ack: async () => {} })
  const heard = w.verdicts.length + w.delivered.length
  await hub.reconnect()
  assert.deepEqual([w.verdicts.length + w.delivered.length, w.notices], [heard, []])
})

test('a listed message is not listed again by the next sweep', async t => {
  const w = world(t)
  await w.wasUp(30)
  w.slack.push(said('DTEST', 2, 'yes'))
  const hub = await w.start()
  await w.pass(1)
  await hub.reconnect()
  assert.equal(w.notices.length, 1)
})

test('a drop while a sweep reads Slack is swept again, not marked as covered', async t => {
  const w = world(t)
  await w.wasUp(30)
  const release = w.hold()
  const hub = await w.start()
  await hub.reconnect()
  release()
  await settle()
  const late = said('DTEST', 1, 'sent during the drop')
  w.slack.push(late)
  await w.pass(2)
  assert.deepEqual(tsOf(w.delivered), [late.ts])
})

test('a failed read keeps its mark, so what it missed is found by the retry', async t => {
  const w = world(t)
  await w.wasUp(30)
  const dm = said('DTEST', 20, 'sent before the network came back')
  w.slack.push(dm)
  w.failing.network = true
  await w.start()
  assert.deepEqual(w.delivered, [])
  w.failing.network = false
  await w.pass(2)
  assert.deepEqual(tsOf(w.delivered), [dm.ts])
})

test('a sweep that outlasts a minute is not joined by a second one', async t => {
  const w = world(t)
  await w.wasUp(30)
  const release = w.hold()
  await w.start()
  await w.pass(3)
  assert.equal(w.count('history'), 1)
  release()
  await settle()
})

test('a message just before the last mark is still read, since the drop is noticed late', async t => {
  const w = world(t)
  await w.wasUp(30)
  const dm = said('DTEST', 33, 'sent as the link died')
  w.slack.push(dm)
  await w.start()
  assert.deepEqual(tsOf(w.delivered), [dm.ts])
})

test('the mark moves while the link is up, so a restart reads only from then', async t => {
  const w = world(t)
  const hub = await w.start()
  await w.pass(180)
  await hub.stop()
  w.slack.push(said('DTEST', -60, 'from two hours before the restart'))
  await w.start()
  assert.deepEqual([w.delivered, w.notices], [[], []])
})

test('a tag search Slack refuses leaves the DM working, backs off, and tells the owner once until it has worked', async t => {
  const w = world(t)
  await w.wasUp(30)
  const dm = said('DTEST', 10, 'check the build')
  w.slack.push(dm)
  w.failing.search = 'missing_scope'
  const hub = await w.start()
  assert.deepEqual(tsOf(w.delivered), [dm.ts])
  await w.pass(10)
  assert.equal(w.count('search'), 4)
  assert.equal(w.count('history'), 1)
  await hub.reconnect()
  const blocked = () => w.notices.filter(n => /could not look for tags of me/.test(n))
  assert.equal(blocked().length, 1)
  assert.match(blocked()[0]!, /missing_scope/)
  w.failing.search = undefined
  await w.pass(70)
  w.failing.search = 'token_revoked'
  await hub.reconnect()
  await w.pass(1)
  assert.equal(blocked().length, 2)
})

test('after six days of a refused search the owner is told once that not all could be read', async t => {
  const w = world(t)
  await w.wasUp(7 * 24 * 60)
  const hub = await w.start()
  await w.pass(3)
  await hub.reconnect()
  await w.pass(3)
  assert.equal(w.notices.filter(n => /could not read everything/.test(n)).length, 1)
})

test('a connection that flaps gets at most one sweep a minute, and the last one is not lost', async t => {
  const w = world(t)
  await w.wasUp(30)
  const hub = await w.start()
  for (let i = 0; i < 5; i++) await hub.reconnect()
  assert.equal(w.count('history'), 1)
  await w.pass(1)
  assert.equal(w.count('history'), 2)
  await w.pass(3)
  assert.equal(w.count('history'), 2)
})

test('a bare yes, no, stop or status never runs, at the top of the DM or after a tag', async t => {
  const w = world(t)
  await w.wasUp(30)
  const bare = [said('DTEST', 9, 'yes'), said('DTEST', 8, 'no'), said('DTEST', 7, 'stop.'), said('DTEST', 6, 'status'),
    said('CTEST1', 5, '<@UBOT> yes'), said('CTEST1', 4, '<@UBOT>, go ahead'), said('CTEST1', 3, '<@UBOT> status', { user: 'UMATE' })]
  w.slack.push(...bare)
  await w.start()
  assert.deepEqual([w.delivered, w.verdicts], [[], []])
  for (const m of bare) assert.ok(w.notices.join().includes(link(m.channel, m.ts)), m.text)
})

test('a reply under an old DM message is found through the thread Kage has a session for', async t => {
  const w = world(t)
  await w.wasUp(30)
  const root = said('DTEST', 9000, 'old task', { buried: true })
  const reply = said('DTEST', 5, 'one more thing', { thread_ts: root.ts })
  w.slack.push(root, reply)
  w.sessions.push(root.ts)
  await w.start()
  assert.deepEqual(tsOf(w.delivered), [reply.ts])
  assert.equal(w.places[0]!.kind, 'dm')
})

test("a teammate's tag a person has answered since is listed, not run", async t => {
  const w = world(t)
  await w.wasUp(30)
  const ask = said('CTEST1', 10, '<@UBOT> send the report', { user: 'UMATE' })
  const answer = said('CTEST1', 8, 'sent it myself', { thread_ts: ask.ts })
  const open = said('CTEST2', 9, '<@UBOT> and this one', { user: 'UMATE' })
  const nudge = said('CTEST2', 7, 'thanks', { user: 'UMATE', thread_ts: open.ts })
  w.slack.push(ask, answer, open, nudge)
  await w.start()
  assert.deepEqual(tsOf(w.delivered), [open.ts])
  assert.ok(w.notices[0]!.includes(link('CTEST1', ask.ts)))
})

test('an old post an app made is judged like a fresh one, so it is not reported', async t => {
  const w = world(t)
  await w.wasUp(300)
  w.slack.push(said('CTEST1', 200, '*Kage:* ask <@UBOT>', { app_id: 'ATEST', client_msg_id: undefined }))
  await w.start()
  assert.deepEqual([w.delivered, w.notices], [[], []])
})

test('a recovered tag in a group DM lands in a group conversation', async t => {
  const w = world(t)
  await w.wasUp(30)
  w.slack.push(said('CTEST1', 5, '<@UBOT> what changed', { mpim: true }))
  await w.start()
  assert.equal(w.places[0]!.kind, 'group')
})

test('a thread Slack will not let Kage read is told once, until a sweep has read everything again', async t => {
  const w = world(t)
  await w.wasUp(30)
  const partial = () => w.notices.filter(n => /could not read everything/.test(n)).length
  w.sessions.push(at(9000))
  w.failing.replies = 'not_in_channel'
  const hub = await w.start()
  await w.pass(2)
  await hub.reconnect()
  assert.equal(partial(), 1)
  w.failing.replies = undefined
  await w.pass(2)
  await hub.reconnect()
  await w.pass(2)
  w.failing.replies = 'not_in_channel'
  await hub.reconnect()
  await w.pass(1)
  assert.equal(partial(), 2)
})

test('every tag in a thread Slack will not let Kage read is listed with its link, once, at each reconnect', async t => {
  const w = world(t)
  await w.wasUp(30)
  const first = said('CTEST1', 1, '<@UBOT> what changed')
  w.slack.push(first)
  w.failing.replies = 'not_in_channel'
  const hub = await w.start()
  const second = said('CTEST2', -1, '<@UBOT> and here')
  w.slack.push(second)
  await w.pass(2)
  await hub.reconnect()
  await w.pass(2)
  await hub.reconnect()
  const listed = w.notices.filter(n => /did not act/.test(n))
  assert.equal(listed.length, 2)
  assert.ok(listed[0]!.includes(link('CTEST1', first.ts)))
  assert.ok(listed[1]!.includes(link('CTEST2', second.ts)) && !listed[1]!.includes(link('CTEST1', first.ts)))
  assert.deepEqual(w.delivered, [])
})

test('tags past the lookups one sweep makes are listed with their links, not lost', async t => {
  const w = world(t)
  await w.wasUp(30)
  const tags = Array.from({ length: 25 }, (_, i) => said('CTEST1', 25 - i, `<@UBOT> task ${i}`))
  w.slack.push(...tags)
  const hub = await w.start()
  await w.pass(2)
  await hub.reconnect()
  assert.deepEqual(tsOf(w.delivered), tags.slice(5).map(m => m.ts).sort())
  assert.equal(w.notices.length, 1)
  for (const m of tags.slice(0, 5)) assert.ok(w.notices[0]!.includes(link('CTEST1', m.ts)), m.text)
})

test('every missed message is listed with its link, twenty to a note', async t => {
  const w = world(t)
  await w.wasUp(300)
  const tags = Array.from({ length: 25 }, (_, i) => said('CTEST1', 200 - i, `<@UBOT> task ${i}`))
  w.slack.push(...tags)
  await w.start()
  assert.equal(w.notices.length, 2)
  for (const m of tags) assert.ok(w.notices.join('\n').includes(link('CTEST1', m.ts)), m.text)
  assert.deepEqual(w.delivered, [])
})

test('an old answer from the owner settles the question in its thread without running', async t => {
  const w = world(t)
  await w.wasUp(300)
  w.slack.push(said('CTEST1', 200, '<@UBOT> keep it running', { thread_ts: at(400) }), said('CTEST1', 190, '<@UBOT> a new task'), said('CTEST2', 180, '<@UBOT> mine', { thread_ts: at(400), user: 'UMATE' }))
  await w.start()
  assert.deepEqual(w.answered, [`CTEST1:${at(400)}`])
  assert.deepEqual(w.delivered, [])
})

test('a deleted thread Kage had a session for is not reported as unread', async t => {
  const w = world(t)
  await w.wasUp(30)
  w.sessions.push(at(9000))
  w.failing.replies = 'thread_not_found'
  await w.start()
  assert.deepEqual(w.notices, [])
})
