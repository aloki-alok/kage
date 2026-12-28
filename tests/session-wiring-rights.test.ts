import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { connect } from 'node:net'
import { sessionKey, type Conversation, type Lane } from '../src/core/conversations.ts'
import type { Task } from '../src/core/task.ts'
import { kageletsDir, writeJob } from '../src/runtime/kagelets/files.ts'
import { until } from './local-hub.ts'
import { OWNER, wiringHub } from './session-wiring-hub.ts'

type Hub = Awaited<ReturnType<typeof wiringHub>>
type Options = { env: Record<string, string | undefined>; settings: { permissions: { deny: string[] }; sandbox?: { filesystem: { denyRead: string[]; denyWrite: string[] } } } }
const CODE = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
const LINK = 'https://test.slack.com/archives/C0TEST1/p1700000000123456'
const thread = (ts: string): Conversation => ({ connector: 'slack', chat: 'C0TEST1', kind: 'channel', thread: ts })

function task(channel: string, ts: string, fromOwner: boolean, more: Partial<Task> = {}): Task {
  return { type: 'task', content: 'PLEASE-HANG', fromOwner, from: fromOwner ? OWNER : 'U0MATE00001', meta: { channel, thread_ts: ts, place: '#test', permalink: '' }, origin: { channel, ts: `${ts}1`, thread: ts }, ...more }
}

const KINDS: Record<string, [Conversation, Task, Lane]> = {
  owner: [thread('1.000001'), task('C0TEST1', '1.000001', true), 'main'],
  teammate: [thread('2.000001'), task('C0TEST1', '2.000001', false), 'main'],
  agent: [thread('3.000001'), task('C0TEST1', '3.000001', false, { agent: { app: 'A0AGENT001' } }), 'main'],
  kagelet: [thread('1700000000.123456'), task('C0TEST1', '1700000000.123456', true), 'side-kagelet-builds'],
  voice: [{ connector: 'voice', chat: 'call1', kind: 'chat' }, task('voice', 'call1', false), 'main'],
  lane: [thread('6.000001'), task('C0TEST1', '6.000001', true), 'side-job-j1'],
}
const keyOf = (kind: string) => sessionKey(KINDS[kind]![0], { lane: KINDS[kind]![2] })

const keyRight = (o: Options) => new Promise<string>((ok, fail) => {
  const { KAGE_KEYS_SOCK: socketPath, KAGE_KEYS_TOKEN: token } = o.env
  if (!socketPath || !token) return void ok('no token')
  request({ socketPath, path: `/${token}/api.example.com/` }, res => {
    let body = ''
    res.on('data', b => { body += b }).on('end', () => ok(body.trim()))
  }).on('error', fail).end()
})

const relayRight = (o: Options) => new Promise<string>((ok, fail) => {
  const { KAGE_SSM_SOCK: sock, KAGE_SSM_TOKEN: token } = o.env
  if (!sock || !token) return void ok('no token')
  let said = ''
  const s = connect(sock, () => s.write(`${JSON.stringify({ token, args: [] })}\n`))
  s.on('data', b => { said += b }).on('close', () => ok(said.trim())).on('error', fail)
})

const REACHES_RELAY = 'error: expected six arguments', NO_RELAY = 'error: no relay for this session'
const REACHES_KEYS = 'kage keys: no key is set for api.example.com', NO_KEYS = 'no token'

describe('the rights a session of the hub holds', () => {
  let hub: Hub
  const options: Record<string, Options> = {}
  before(async () => {
    hub = await wiringHub({ harness: { maxSessions: 30 }, sessionKeys: { DEMO_KEY: { host: 'api.example.com' } } }, {}, home => {
      writeJob(kageletsDir(home.dir), 'builds', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: all\nby: owner\n---\nBuild.\n`)
    })
    for (const [kind, [c, t, lane]] of Object.entries(KINDS)) {
      await hub.deliver(c, t, lane)
      await hub.session(keyOf(kind))
      await until(`open turn for ${kind}`, 30_000, () => hub.ask<number>('open', { key: keyOf(kind) }), hub.log)
      options[kind] = await hub.ask<Options>('options', { key: keyOf(kind) })
    }
  }, { timeout: 120_000 })
  after(() => hub.close())

  for (const [kind, owns] of [['owner', true], ['lane', true], ['teammate', false], ['agent', false]] as const) {
    test(`the ${kind} session gets its relay and key tokens with the rights of its sender`, async () => {
      assert.deepEqual(await hub.ask('issued', { key: keyOf(kind) }), { ssm: owns, keys: owns })
      assert.equal(await keyRight(options[kind]!), owns ? REACHES_KEYS : NO_KEYS)
      const relay = await relayRight(options[kind]!)
      assert.equal(relay, owns ? REACHES_RELAY : NO_RELAY)
    })
  }

  for (const kind of ['kagelet', 'voice']) {
    test(`the ${kind} session gets no relay or key token`, async () => {
      assert.deepEqual([await keyRight(options[kind]!), await relayRight(options[kind]!)], [NO_KEYS, NO_KEYS])
    })
  }

  test('the settings files and owner.key are closed to the file tools of a session', () => {
    const { deny } = options.teammate!.settings.permissions
    for (const rule of ['Read(//DIR/secrets.json)', 'Read(//DIR/owner.key)', 'Edit(//DIR/owner.key)', 'Edit(//DIR/config.json)', 'Edit(//DIR/secrets.json)']) assert.ok(deny.includes(rule.replace('/DIR', hub.dir)), rule)
    assert.ok(options.teammate!.settings.sandbox!.filesystem.denyRead.includes(`${hub.dir}/owner.key*`))
  })

  test('the code folder is closed to writes from a walled session', () => {
    assert.ok(options.kagelet!.settings.permissions.deny.includes(`Edit(/${CODE}/**)`), JSON.stringify(options.kagelet!.settings.permissions.deny))
    assert.ok(options.teammate!.settings.sandbox!.filesystem.denyWrite.includes(CODE))
  })
})
