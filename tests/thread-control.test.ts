import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { OWN_TURN_STOPPED, STOP_REFUSED } from '../src/core/board.ts'
import { OFF_LIMITS } from '../src/core/blocks.ts'
import { typedInTerminal } from '../src/core/task.ts'
import { CHAT, keyOf, MATE, OTHER, OWNER, task, threadHub } from './thread-control-hub.ts'

type Hub = Awaited<ReturnType<typeof threadHub>>
const NEVER = '0 0 30 2 *'
const STOPPED = 'Stopped now: the turn in progress was cut. The next tag starts it again.'
const lostRuns = (hub: Hub) => Object.values((hub.store().load('lost-runs') ?? {}) as Record<string, { key: string }>).map(r => r.key)
const closedThreads = (hub: Hub) => (hub.store().load('closed-threads') ?? []) as string[]
const lost = (ts: string, more: object = {}) => ({ key: keyOf(ts), task: task(ts, OWNER, 'say again', more), since: Date.now(), tries: 1, touched: Date.now(), at: 1, starts: 99 })

async function hangs(hub: Hub, ts: string, by: string, lane: 'main' | `side-${string}` = 'main') {
  const before = hub.inThread(ts).filter(p => p === 'working on it').length
  await hub.deliver(ts, task(ts, by, 'PLEASE-HANG'), by, lane)
  await hub.until(`a hanging turn in ${ts}`, () => hub.inThread(ts).filter(p => p === 'working on it').length > before)
}

describe('thread control in a booted hub', () => {
  let hub: Hub
  before(async () => {
    hub = await threadHub(store => {
      store.save('closed-threads', [keyOf('400.1'), keyOf('401.1')])
      store.save('thread-meta', { [keyOf('402.1')]: { archived: 1, title: 'kept' } })
    })
  }, { timeout: 60_000 })
  after(() => hub.close())

  test('the person who started a thread and the owner may stop it, and nobody else', { timeout: 90_000 }, async () => {
    await hangs(hub, '100.1', MATE)
    await hub.deliver('100.1', task('100.1', OTHER, 'say me too'), OTHER)
    assert.equal(await hub.stop('100.1', OTHER, false), STOP_REFUSED)
    assert.equal(await hub.stop('100.1', OTHER), STOP_REFUSED)
    assert.match(await hub.stop('100.1', MATE), /^Stopped now: the turn in progress was cut\./)
    await hangs(hub, '101.1', MATE)
    assert.equal(await hub.stop('101.1', OWNER), STOPPED)
  })

  test('a task with no sender named leaves the thread to the owner', { timeout: 90_000 }, async () => {
    await hub.deliver('102.1', task('102.1', MATE, 'PLEASE-HANG'))
    await hub.said('102.1', 'working on it')
    await hub.deliver('102.1', task('102.1', MATE, 'say later'), MATE)
    assert.equal(await hub.stop('102.1', MATE, false), STOP_REFUSED)
    assert.equal(await hub.stop('102.1', OWNER), 'Stopped now: the turn in progress was cut. 1 waiting message was let go. The next tag starts it again.')
  })

  test('a person who started only a side lane may not stop the thread', { timeout: 90_000 }, async () => {
    await hangs(hub, '103.1', MATE, 'side-1')
    assert.equal(await hub.stop('103.1', MATE, false), STOP_REFUSED)
    await hub.stop('103.1', OWNER)
  })

  test('a person may end their own running request in another thread with stop now', { timeout: 90_000 }, async () => {
    await hub.deliver('104.1', task('104.1', MATE, 'say first'), MATE)
    await hub.said('104.1', 'echo: say first')
    await hub.until('the first turn over', () => hub.ledger(l => l.eventsAfter(0, 1000).some(e => e.kind === 'run.end' && e.who === keyOf('104.1'))))
    await hangs(hub, '104.1', OTHER)
    assert.equal(await hub.stop('104.1', OTHER, false), STOP_REFUSED)
    assert.equal(await hub.stop('104.1', OTHER), OWN_TURN_STOPPED)
    await hub.stop('104.1', OWNER)
  })

  test('a stop ends the side lanes, names the schedules that keep running and records the cut run', { timeout: 90_000 }, async () => {
    hub.store().addSchedule({ id: 'keeps', key: keyOf('200.1'), cron: NEVER, prompt: 'water the plants', recurring: true, fromOwner: true, created: Date.now(), lastFired: Date.now() })
    await hangs(hub, '200.1', OWNER)
    await hangs(hub, '200.1', OWNER, 'side-1')
    assert.equal(await hub.stop('200.1', OWNER, false), 'Stopping after the current turn. Its side lane stops too. Its schedule keeps running: water the plants. The next tag starts it again.')
    assert.equal(await hub.stop('200.1', OWNER), 'Stopped now: the turn in progress was cut. Its side lane stops too. Its schedule keeps running: water the plants. The next tag starts it again.')
    const ends = hub.ledger(l => l.eventsAfter(0, 1000)).filter(e => e.kind === 'run.end' && e.who.startsWith(keyOf('200.1')))
    assert.deepEqual(ends.map(e => [e.who, e.detail.includes('cut: stopped')]), [[keyOf('200.1', 'side-1'), true], [keyOf('200.1'), true]])
    assert.equal(await hub.stop('200.1', OWNER), 'No session runs in this thread. Its schedule keeps running: water the plants.')
  })

  test('a stop lets go of a retry that waits, and marks its message', { timeout: 90_000 }, async () => {
    const dropped = task('201.1', OWNER, 'PLEASE-DROP')
    await hub.deliver('201.1', dropped, OWNER)
    await hub.until('a kept run', () => lostRuns(hub).includes(keyOf('201.1')))
    assert.match(await hub.stop('201.1', OWNER), / 1 waiting message was let go\. /)
    assert.deepEqual(lostRuns(hub), [])
    await hub.until('the stop mark', () => hub.reactions(dropped.origin.ts).includes('octagonal_sign'))
  })

  test('a task for a closed thread is dropped with one line, and the owner opens it again', { timeout: 90_000 }, async () => {
    assert.equal(await hub.deliver('400.1', task('400.1', MATE, 'say hello'), MATE), 'sent')
    await hub.said('400.1', OFF_LIMITS)
    assert.equal(hub.store().trust(keyOf('400.1')), undefined)
    assert.equal(hub.store().sessions()[keyOf('400.1')], undefined)
    assert.match(hub.log(), /closed thread, task dropped/)
    assert.equal(await hub.deliver('401.1', task('401.1', OWNER, 'say timed', { scheduled: true }), undefined), 'sent')
    assert.ok(closedThreads(hub).includes(keyOf('401.1')))
    await hub.deliver('401.1', task('401.1', OWNER, 'say open up'), OWNER)
    await hub.said('401.1', 'echo: say open up')
    assert.deepEqual(closedThreads(hub), [keyOf('400.1')])
  })

  test('a new task brings an archived thread back', { timeout: 90_000 }, async () => {
    await hub.deliver('402.1', task('402.1', MATE, 'say back'), MATE)
    assert.deepEqual(hub.store().load('thread-meta'), { [keyOf('402.1')]: { title: 'kept' } })
  })

  test('a delivery keeps the thread, its topic and whether it starts or resumes a session', { timeout: 90_000 }, async () => {
    await hub.deliver('500.1', task('500.1', MATE, 'say topic words'), MATE)
    assert.equal(hub.store().conversation(keyOf('500.1'))?.place, '#test')
    assert.match(hub.store().topic(keyOf('500.1')) ?? '', /say topic words/)
    await hub.said('500.1', 'echo: say topic words')
    await hub.deliver('500.1', task('500.1', MATE, 'say once more'), MATE)
    await hub.until('both log lines', () => /task for #test \([^)]*\): not from the owner, new session[\s\S]*task for #test \([^)]*\): not from the owner, resumes its session/.test(hub.log()))
  })

  test('trust is noted per thread: owner only until anyone else writes there', { timeout: 90_000 }, async () => {
    const trust = (ts: string) => hub.store().trust(keyOf(ts))
    await hub.deliver('600.1', task('600.1', OWNER, 'say mine'), OWNER)
    assert.equal(trust('600.1'), true)
    await hub.deliver('600.1', task('600.1', MATE, 'say theirs'), MATE)
    await hub.deliver('600.1', task('600.1', OWNER, 'say mine again'), OWNER)
    assert.equal(trust('600.1'), false)
    await hub.deliver('601.1', task('601.1', OWNER, 'say needed', { need: { name: 'x', id: '1' } }), OWNER)
    assert.equal(trust('601.1'), undefined)
    await hub.deliver('601.1', task('601.1', OWNER, 'say after'), OWNER)
    assert.equal(trust('601.1'), false)
  })

  test('a yes the owner types to an open ask is learned', { timeout: 90_000 }, async () => {
    hub.ledger(l => l.add('waiting', ['open', keyOf('602.1'), 'https://x/p', 'Read the prod db?', 'prod-read', 'db.example.test', MATE, 'ask']))
    await hub.deliver('602.1', task('602.1', OWNER, '', { content: typedInTerminal('yes') }), OWNER)
    assert.deepEqual(hub.store().trustLines().map(l => [l.who, l.kind, l.answer]), [[MATE, 'prod-read', 'yes']])
  })

  test('a session that cannot start fails the delivery, and the next one starts', { timeout: 90_000 }, async () => {
    await hub.breakStart(true)
    try { assert.equal(await hub.deliver('700.1', task('700.1', MATE, 'say broken'), MATE), 'failed') } finally { await hub.breakStart(false) }
    assert.equal(await hub.stop('700.1', MATE), 'No session runs in this thread.')
  })

  test('a task that could not be delivered is marked on its message, or told to the owner', { timeout: 90_000 }, async () => {
    const own = task('701.1', MATE, 'say lost')
    await hub.failed(own)
    await hub.until('the failed mark', () => hub.reactions(own.origin.ts).includes('warning'))
    await hub.failed(task('702.1', OWNER, 'say timed', { origin: { channel: CHAT, ts: '' }, meta: { channel: CHAT, thread_ts: '702.1', place: '#timed', permalink: '' } }))
    await hub.posted('could not start a session for a scheduled run in #timed')
    await hub.failed(task('703.1', OWNER, 'say mail', { meta: { channel: 'email', thread_ts: '703.1', place: 'mail from Ana', permalink: '' } }))
    await hub.posted('so that message has no answer yet')
    assert.match(hub.log(), /could not deliver to a session: #test/)
  })

  test('a failed delivery takes a due one-time job off the schedule, and counts against a job that stays', { timeout: 90_000 }, async () => {
    for (const id of ['due1', 'stays1']) hub.store().addSchedule({ id, key: keyOf('704.1'), cron: NEVER, prompt: 'say due', recurring: id === 'stays1', fromOwner: true, created: Date.now(), lastFired: 0 })
    await hub.failed(task('704.1', OWNER, 'say due', { job: 'due1', due: true, scheduled: true, once: true }))
    await hub.failed(task('704.1', OWNER, 'say due', { job: 'stays1', scheduled: true }))
    assert.deepEqual(hub.store().schedules().map(s => s.id).filter(id => ['due1', 'stays1'].includes(id)), ['stays1'])
    assert.equal(hub.store().jobState('stays1').runs?.failed, 1)
  })
})

describe('a thread while the usage limit holds work', () => {
  test('lets go of the held work when it is stopped', { timeout: 120_000 }, async () => {
    const hub = await threadHub()
    try {
      const held = task('202.1', OWNER, 'say held'), source = `slack:${CHAT}:${held.origin.ts}`
      await hub.take(source)
      await hub.drain()
      assert.equal(await hub.deliver('202.1', held, OWNER), 'held')
      assert.equal(hub.store().trust(keyOf('202.1')), undefined)
      assert.equal(await hub.stop('202.1', OWNER), 'Stopped. 1 waiting message was let go. The next tag starts it again.')
      assert.deepEqual([hub.store().held(), hub.store().raw(source)], [[], undefined])
    } finally {
      await hub.close()
    }
  })
})

describe('a run the hub gives up on', () => {
  test('is marked failed, and a job says its turn was left unfinished', { timeout: 120_000 }, async () => {
    const quiet = lost('800.1'), job = lost('801.1', { job: 'every', scheduled: true })
    const hub = await threadHub(store => {
      store.save('lost-runs', { a: quiet, b: job })
      store.addSchedule({ id: 'every', key: keyOf('801.1'), cron: NEVER, prompt: 'say again', recurring: true, fromOwner: true, created: Date.now(), lastFired: Date.now() })
    })
    try {
      await hub.retry()
      await hub.until('the failed mark', () => hub.reactions(quiet.task.origin.ts).includes('warning'))
      await hub.posted('#test: ')
      assert.equal(hub.posts().filter(p => p.text.includes('#test: ')).length, 1)
    } finally {
      await hub.close()
    }
  })
})
