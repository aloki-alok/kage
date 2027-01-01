import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionKey, type Conversation, type Lane } from '../src/core/conversations.ts'
import { OWNER_TOOLS, expected, ORDER } from './session-wiring-expected.ts'
import type { Task } from '../src/core/task.ts'
import { kageletsDir, writeJob } from '../src/runtime/kagelets/files.ts'
import { freePort, OWNER, wiringHub, type Seen } from './session-wiring-hub.ts'

type Hub = Awaited<ReturnType<typeof wiringHub>>
const LINK = 'https://test.slack.com/archives/C0TEST1/p1700000000123456'
const thread = (ts: string): Conversation => ({ connector: 'slack', chat: 'C0TEST1', kind: 'channel', thread: ts })
const call: Conversation = { connector: 'voice', chat: 'call1', kind: 'chat' }

let messages = 0
function task(channel: string, ts: string, fromOwner: boolean, more: Partial<Task> = {}): Task {
  return { type: 'task', content: 'say hello', fromOwner, from: fromOwner ? OWNER : 'U0MATE00001', meta: { channel, thread_ts: ts, place: '#test', permalink: '' }, origin: { channel, ts: `${ts}${++messages}`, thread: ts }, ...more }
}

const KINDS: [string, Conversation, Task, Lane][] = [
  ['owner', thread('1.000001'), task('C0TEST1', '1.000001', true), 'main'],
  ['teammate', thread('2.000001'), task('C0TEST1', '2.000001', false), 'main'],
  ['agent', thread('3.000001'), task('C0TEST1', '3.000001', false, { agent: { app: 'A0AGENT001' } }), 'main'],
  ['kagelet', thread('1700000000.123456'), task('C0TEST1', '1700000000.123456', true), 'side-kagelet-posts'],
  ['voice', call, task('voice', 'call1', false), 'main'],
  ['side', thread('6.000001'), task('C0TEST1', '6.000001', true), 'side-job-j1'],
  ['dream', { connector: 'slack', chat: 'D0TESTDM1', kind: 'dm', agentDm: true }, task('D0TESTDM1', '7.000001', true), 'side-dream'],
]

async function started() {
  const [meeting, sms] = [await freePort(), await freePort()]
  return wiringHub({
    harness: { maxSessions: 30, jobModel: 'fable' }, sharedTools: ['mcp__shared__look'], owner: { channel: 'whatsapp' }, fastSearch: true, sessionKeys: { DEMO_KEY: { host: 'api.example.com' } },
    dbRead: { routes: { demo: 'true' } }, kagelets: { dailyUsd: 3, dbRead: { command: 'true', maxRows: 7 } },
    connectors: { call: { command: 'true', people: ['ana'] }, voice: { model: 'haiku' }, meeting: { port: meeting }, sms: { from: '+15550000000', publicUrl: 'https://example.com', accountSid: 'AC0FAKE', port: sms } },
  }, { meetingToken: 'meeting-FAKE', twilioAuthToken: 'twilio-FAKE' }, home => {
    writeJob(kageletsDir(home.dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\n---\nWrite and post.\n`)
  })
}

describe('what a session of the hub gets', () => {
  let hub: Hub
  const seen: Record<string, Seen> = {}
  before(async () => {
    hub = await started()
    for (const [name, c, t, lane] of KINDS) {
      await hub.deliver(c, t, lane)
      seen[name] = await hub.session(sessionKey(c, { lane }))
    }
  }, { timeout: 120_000 })
  after(() => hub.close())

  for (const [name, c, , lane] of KINDS) {
    test(`the ${name} session gets the same tools, trust flags and context`, () => {
      const want = expected[name]!, got = seen[name]!
      assert.deepEqual(got.tools, [...OWNER_TOOLS.filter(t => !want.without.includes(t)), ...want.with].sort())
      assert.deepEqual(JSON.parse(JSON.stringify(got.flags)), want.flags)
      assert.deepEqual(JSON.parse(JSON.stringify(got.ctx).replaceAll(hub.dir, '<dir>')), { ...want.ctx, given: { ...want.ctx.given as object, chat: sessionKey(c, { lane }) } })
    })
  }

  test('the sessions are built with the same hub-wide trust settings', async () => {
    assert.deepEqual(await hub.ask('wiring'), { sandbox: [false, true], ownerIds: [OWNER, 'D0TESTDM1'], sharedTools: ['mcp__shared__look'], trusted: [false, false], readToken: 64, ownerLimits: 'function', lean: ['object', 'object'] })
  })

  test('the parts start in the same order', async () => {
    assert.deepEqual(await hub.ask('order'), ORDER)
  })
})
