import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sessionKey, type Conversation, type Lane } from '../src/core/conversations.ts'
import { memoryDirs } from '../src/core/guards.ts'
import type { Task } from '../src/core/task.ts'
import { askSocket } from '../src/runtime/hub-client.ts'
import { kageletsDir, writeJob } from '../src/runtime/kagelets/files.ts'
import { openLedgers } from '../src/runtime/ledger.ts'
import { openStore } from '../src/runtime/store.ts'
import { until } from './local-hub.ts'
import { freePort, OWNER, wiringHub } from './session-wiring-hub.ts'

type Hub = Awaited<ReturnType<typeof wiringHub>>
type Said = { refused: boolean; text: string }
const [MATE, TRUSTED, UNLISTED, AGENT] = ['U0MATE00001', 'U0TRUSTED01', 'U0OTHER0001', 'U0FOREIGN01']
const NEVER = '0 0 30 2 *'
const LINK = 'https://test.slack.com/archives/C0TEST1/p1700000000123456'
const thread = (ts: string): Conversation => ({ connector: 'slack', chat: 'C0TEST1', kind: 'channel', thread: ts })

function task(ts: string, from: string, more: Partial<Task> = {}): Task {
  return { type: 'task', content: 'PLEASE-HANG', fromOwner: from === OWNER, from, meta: { channel: 'C0TEST1', thread_ts: ts, place: '#test', permalink: '' }, origin: { channel: 'C0TEST1', ts: `${ts}1`, thread: ts }, ...more }
}

async function started() {
  const github = await freePort()
  return wiringHub({
    harness: { maxSessions: 30, leanSessions: false }, askOtherAgents: false,
    people: { teammates: [{ user: MATE }, { user: TRUSTED, trusted: true }], agents: [{ app: 'A0FOREIGN1', owner: MATE, tag: AGENT }] },
    connectors: { call: { command: 'true' }, github: { login: 'sam', userId: 1, port: github, app: { id: 1, slug: 'kage-test' } } },
  }, { githubSecret: 'github-FAKE', githubAppKey: 'key-FAKE' }, home => {
    const store = openStore(`${home.dir}/kage.db`)
    for (const [id, byOwner] of [['owner-job', true], ['mate-job', false]] as const) store.addSchedule({ id, key: 'C0TEST1:9.000001', cron: NEVER, prompt: id, recurring: true, fromOwner: false, ...byOwner && { byOwner }, created: Date.now(), lastFired: 0 })
    store.save('github-tagged', { 'C0TEST1:5.000001': { chat: 'sam/repo#1', installation: 1 } })
    const ledgers = openLedgers(home.dir)
    ledgers.add('waiting', ['open', 'C0TEST1:8.000001', '', 'Which colour?'])
    ledgers.close()
    writeJob(kageletsDir(home.dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\n---\nWrite and post.\n`)
  })
}

describe('what a session of the hub can do', () => {
  let hub: Hub
  before(async () => { hub = await started() }, { timeout: 90_000 })
  after(() => hub.close())

  async function session(ts: string, from: string, more: Partial<Task> = {}, lane: Lane = 'main') {
    const key = sessionKey(thread(ts), { lane })
    await hub.deliver(thread(ts), task(ts, from, more), lane)
    await until(`open turn in ${key}`, 30_000, () => hub.ask<number>('open', { key }), hub.log)
    const at = { channel: 'C0TEST1', thread_ts: ts }
    return {
      key,
      use: (tool: string, args: object = {}) => hub.ask<Said>('use', { key, tool, args: { ...at, ...args } }),
      step: (tool: string, input: object) => hub.ask<string>('step', { key, tool, input }),
    }
  }

  test('a run of a job the owner made may ring a phone', async () => {
    const run = await session('1.000001', MATE, { job: 'owner-job', scheduled: true })
    assert.deepEqual(await run.use('phone', { who: 'owner', reason: 'prod is down' }), { refused: false, text: 'phoning owner now' })
  })

  test('a run of a job a teammate made leaves the phone to the owner', async () => {
    const run = await session('1.000002', MATE, { job: 'mate-job', scheduled: true })
    const said = await run.use('phone', { who: 'owner', reason: 'prod is down' })
    assert.match(said.text, /only the owner's own task, or a run of a job the owner made, may phone/)
  })

  test('a job in a chat an agent started asks the owner before it messages a person', async () => {
    const key = 'mac:agent-codex-1', at = { channel: 'mac', thread_ts: 'agent-codex-1' }, ownerKey = readFileSync(join(hub.dir, 'owner.key'), 'utf8').trim()
    const socket = <T>(question: object) => askSocket<T>(join(hub.dir, 'router.sock'), { ...question, ownerKey })
    await hub.deliver({ connector: 'mac', chat: 'agent-codex-1', kind: 'chat' }, { ...task('1.1', MATE, { scheduled: true }), meta: { ...at, place: 'agent', permalink: '' }, origin: { channel: 'mac', ts: '' } })
    await until(`open turn in ${key}`, 30_000, () => hub.ask<number>('open', { key }), hub.log)
    const sending = hub.ask<Said>('use', { key, tool: 'message_people', args: { ...at, thread_ts: 'x', users: [MATE], text: 'The build is green.' } })
    const card = await until('card', 30_000, async () => (await socket<{ rows: { id: string; key: string }[] }>({ type: 'cards' })).rows.find(c => c.key === key), hub.log)
    await socket({ type: 'verdict', id: card.id, behavior: 'deny' })
    assert.match((await sending).text, /The owner said no/)
  })

  test('a trusted teammate on the list gets the connectors a trusted person gets', async () => {
    const trusted = await session('2.000001', TRUSTED, { trusted: TRUSTED })
    assert.equal(await trusted.step('mcp__crm__lookup', {}), 'runs')
  })

  test('a person off the trusted list gets what a teammate gets', async () => {
    const unlisted = await session('2.000002', UNLISTED, { trusted: UNLISTED })
    assert.equal(await unlisted.step('mcp__crm__lookup', {}), 'deny')
  })

  test('with lean sessions off, a teammate session reads the user settings', async () => {
    const mate = await session('3.000001', MATE)
    const { settingSources } = await hub.ask<{ settingSources: string[] }>('options', { key: mate.key })
    assert.deepEqual(settingSources, ['user', 'project', 'local'])
  })

  test("a reply that tags another person's agent comes back unsent", async () => {
    const owner = await session('4.000001', OWNER)
    const said = await owner.use('reply', { text: `<@${AGENT}> please check the build` })
    assert.match(said.text, /is another person's agent/)
  })

  test('a reply in a thread where a GitHub tag waits is asked to say whether it answers the tag', async () => {
    const owner = await session('5.000001', OWNER)
    const said = await owner.use('reply', { text: 'The build is green.' })
    assert.match(said.text, /a GitHub tag in this thread still waits for its answer/)
  })

  test("a session writes Kage's own memory, and the owner's memory stays as it is", async () => {
    const owner = await session('6.000001', OWNER)
    const memory = memoryDirs(hub.home, `${hub.dir}/env`)
    assert.equal(await owner.step('Write', { file_path: `${memory.own}/note.md`, content: 'x' }), 'runs')
    assert.equal(await owner.step('Write', { file_path: `${memory.owner}/note.md`, content: 'x' }), 'deny')
  })

  test('a job a session schedules is kept under that session and listed to it', async () => {
    const owner = await session('7.000001', OWNER)
    const made = await owner.use('schedule', { cron: '0 9 1 1 *', prompt: 'look at the build', recurring: false })
    assert.equal(made.refused, false, made.text)
    assert.equal(hub.store().schedules().find(s => s.prompt === 'look at the build')?.key, owner.key)
    assert.match((await owner.use('schedules')).text, /look at the build/)
  })

  test('the owner writing in a thread marks the question waiting there as answered', async () => {
    await session('8.000001', OWNER)
    const ledgers = openLedgers(hub.dir)
    try { assert.match(ledgers.text('waiting'), /\tanswered\tC0TEST1:8\.000001\t/) } finally { ledgers.close() }
  })

  test('a kagelet run is kept while it works, and cut once it has been quiet too long', async () => {
    await session('1700000000.123456', OWNER, {}, 'side-kagelet-posts')
    const ends = () => {
      const ledgers = openLedgers(hub.dir)
      try { return ledgers.eventsAfter(0, 1000).filter(e => e.who === 'posts' && e.kind === 'run.end').map(e => e.detail.split(',')[0]) } finally { ledgers.close() }
    }
    await hub.ask('quiet', { ms: 60_000 })
    assert.deepEqual(ends(), [])
    await hub.ask('quiet', { ms: 3_600_000 })
    await until('the end of the cut run', 10_000, async () => ends().some(e => e?.startsWith('cut')), hub.log)
  })
})
