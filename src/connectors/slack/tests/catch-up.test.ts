import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { SocketModeClient } from '@slack/socket-mode'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectSlack } from '../connect.ts'
import { openStore } from '../../../runtime/store.ts'
import type { Task } from '../../../core/task.ts'

const NOW = Date.parse('2026-01-05T12:00:00Z')
const MINUTE = 60_000
const at = (minutesAgo: number) => ((NOW - minutesAgo * MINUTE) / 1000).toFixed(6)
const link = (channel: string, ts: string) => `https://test.example/${channel}/${ts}`
const newer = (ts: string, oldest?: string) => !oldest || Number(ts) > Number(oldest)
const settle = async () => { for (let i = 0; i < 100; i++) await new Promise(r => setImmediate(r)) }

type Message = { channel: string; ts: string; user: string; text: string; thread_ts?: string; client_msg_id: string; latest_reply?: string }
const said = (channel: string, minutesAgo: number, text: string, extra: Partial<Message> = {}): Message =>
  ({ channel, ts: at(minutesAgo), user: 'UOWNER', text, client_msg_id: `m${minutesAgo}${channel}`, ...extra })

function world(t: TestContext) {
  t.mock.method(SocketModeClient.prototype, 'start', async () => ({}) as never)
  t.mock.method(SocketModeClient.prototype, 'disconnect', async () => {})
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: NOW })
  const dir = mkdtempSync(join(tmpdir(), 'kage-catch-up-'))
  const store = openStore(join(dir, 'kage.db'))
  t.after(() => { mock.timers.reset(); rmSync(dir, { recursive: true, force: true }) })
  const slack: Message[] = [], delivered: Task[] = [], notices: string[] = [], verdicts: string[] = [], calls: string[] = []
  const inThread = (m: Message) => !!m.thread_ts && m.thread_ts !== m.ts
  const client = (me: string) => ({
    auth: { test: async () => ({ team_id: 'TTEST', user_id: me }) },
    conversations: {
      open: async () => ({ channel: { id: 'DTEST' } }),
      info: async () => ({ channel: { name: 'general' } }),
      history: async (a: { channel: string; latest?: string }) => {
        calls.push('history')
        return { messages: slack.filter(m => m.channel === a.channel && !inThread(m) && !a.latest).sort((x, y) => Number(y.ts) - Number(x.ts)) }
      },
      replies: async (a: { channel: string; ts: string; oldest?: string }) => {
        calls.push('replies')
        return { messages: slack.filter(m => m.channel === a.channel && (m.ts === a.ts || m.thread_ts === a.ts) && (m.ts === a.ts || newer(m.ts, a.oldest) || m.ts === a.oldest)) }
      },
    },
    search: { messages: async () => {
      calls.push('search')
      return { messages: { matches: slack.filter(m => m.text.includes('<@UBOT>')).sort((x, y) => Number(y.ts) - Number(x.ts))
        .map(m => ({ ts: m.ts, user: m.user, channel: { id: m.channel }, permalink: `${link(m.channel, m.ts)}${m.thread_ts ? `?thread_ts=${m.thread_ts}` : ''}` })), paging: { pages: 1 } } }
    } },
    users: { info: async () => ({ user: { real_name: 'Sam Test' } }) },
    reactions: { add: async () => ({ ok: true }), remove: async () => ({ ok: true }) },
    chat: {
      getPermalink: async (a: { channel: string; message_ts: string }) => ({ permalink: link(a.channel, a.message_ts) }),
      postMessage: async (a: { text: string }) => { notices.push(a.text); return { ok: true } },
    },
  })
  const hub = {
    deliver: (_c: unknown, task: Task) => { delivered.push(task); return 'sent' },
    take: (source: string, connector: string, payload: string | null) => store.take(source, connector, payload, Date.now()),
    handled: (source: string) => store.handled(source),
    has: (source: string) => store.has(source),
    posted: () => '',
    verdict: (id: string) => { verdicts.push(id); return true },
    stop: () => { verdicts.push('stop'); return 'stopped' },
    threadVerdict: () => { verdicts.push('thread'); return 'allow' },
  }
  const start = async () => {
    const link = await connectSlack({ dir, appToken: 'test', userToken: 'test', bot: client('UBOT') as never, user: client('UOWNER') as never,
      name: 'kage', title: 'Kage', teammates: [], apps: [], saved: store, hub: hub as never })
    const emit = async (name: string, delivery?: object) => { (link.transport as unknown as { emit(n: string, d?: object): void }).emit(name, delivery); await settle() }
    await emit('connected')
    return { emit }
  }
  const pass = async (minutes: number) => { for (let i = 0; i < minutes; i++) { mock.timers.tick(MINUTE); await settle() } }
  const wasUp = async (minutesAgo: number) => { mock.timers.setTime(NOW - minutesAgo * MINUTE); await start(); mock.timers.setTime(NOW) }
  return { slack, delivered, notices, verdicts, calls, start, pass, wasUp }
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
  await w.wasUp(300)
  const dm = said('DTEST', 200, 'merge it')
  const mention = said('CTEST1', 180, '<@UBOT> deploy this')
  w.slack.push(dm, mention)

  await w.start()
  await w.start()
  assert.deepEqual(w.delivered, [])
  assert.equal(w.notices.length, 1)
  assert.ok(w.notices[0]!.includes(link('DTEST', dm.ts)) && w.notices[0]!.includes(link('CTEST1', mention.ts)))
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
