import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { openStore } from '../src/runtime/store.ts'
import { openLedgers } from '../src/runtime/ledger.ts'
import { costRows } from '../src/core/ledgers.ts'
import { emptyInstall, startHub, until } from './local-hub.ts'

type Hub = Awaited<ReturnType<typeof startHub>>

async function begin(hub: Hub, text: string) {
  const got = await hub.act('start', { text })
  assert.ok(typeof got.key === 'string', JSON.stringify(got))
  return got.key as string
}

async function withHub(seed: (store: ReturnType<typeof openStore>, dir: string) => void, run: (hub: Hub, restart: (stopped?: (store: ReturnType<typeof openStore>) => void) => Promise<Hub>, store: () => ReturnType<typeof openStore>, dir: string) => Promise<void>) {
  const at = emptyInstall(), store = () => openStore(join(at.dir, 'kage.db'))
  seed(store(), at.dir)
  let hub = await startHub(at)
  try {
    await run(hub, async stopped => {
      await hub.stop()
      stopped?.(store())
      return hub = await startHub(at)
    }, store, at.dir)
  } finally {
    await hub.stop()
    rmSync(at.home, { recursive: true, force: true })
  }
}

function ledgersOf<T>(dir: string, read: (l: ReturnType<typeof openLedgers>) => T) {
  const l = openLedgers(dir)
  try { return read(l) } finally { l.close() }
}

const runsOf = (dir: string, key: string) => ledgersOf(dir, l => l.eventsAfter(0, 1000).filter(e => e.who === key && e.kind.startsWith('run.'))
  .map(e => e.kind === 'run.start' ? / rerun=\w+/.exec(e.detail)?.[0].trim() ?? 'first' : / outcome=(\w+)|^(cut)/.exec(e.detail)?.slice(1).find(Boolean)))

const booked = (dir: string, key: string) => ledgersOf(dir, l => costRows(l.text('costs')).filter(r => r.key === key).reduce((sum, r) => sum + r.usd, 0))

const owedUntil = (until: number) => ({ until, runs: [] })

function oneSessionOnly(store: ReturnType<typeof openStore>, dir: string) {
  store.seen('mac:once', { connector: 'mac', chat: 'once', kind: 'dm' }, 'the app', Date.now())
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, autoUpdate: false, report: { enabled: false }, harness: { maxSessions: 1 } }))
}

function removeFromTerminal(dir: string, id: string) {
  const env = { PATH: process.env.PATH, HOME: join(dir, '..', '..'), KAGE_ENV: join(dir, 'env') }
  const ran = spawnSync(process.execPath, [new URL('../src/cli/schedule.ts', import.meta.url).pathname, 'rm', id], { env, encoding: 'utf8' })
  return ran.stdout + ran.stderr
}

async function openInTerminal(dir: string, key: string) {
  const terminal = connect(join(dir, 'router.sock')), closedPid = spawnSync('true').pid
  terminal.on('error', () => {})
  terminal.write(`${JSON.stringify({ type: 'hold', key, pid: closedPid, ownerKey: readFileSync(join(dir, 'owner.key'), 'utf8').trim() })}\n`)
  const [answer] = await once(terminal, 'data')
  return { took: JSON.parse(String(answer)) as { cut?: string }, close: () => terminal.destroy() }
}

describe('the real hub with a fake Claude', { concurrency: true }, () => {
  test('a follow-up accepted while every slot is busy is still answered after the hub is killed', { timeout: 150_000 }, () => withHub(oneSessionOnly, async (hub, restart, _store, dir) => {
    const chat = await begin(hub, 'say hello')
    await hub.said('echo: say hello', 30_000, chat)
    await hub.act('end', { key: chat, cut: true })
    const hog = await begin(hub, 'PLEASE-HANG')
    await hub.said('working on it', 30_000, hog)
    const told = await hub.act('tell', { key: chat, text: 'say are you there' })
    assert.ok(!told.refused, JSON.stringify(told))
    const after = await restart(() => writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, autoUpdate: false, report: { enabled: false } })))
    const asked = async () => (await after.get<{ entries: { kind: string; text?: string }[] }>(`/api/chat?key=${encodeURIComponent(chat)}`)).entries.filter(e => e.kind === 'asked' && e.text === 'say are you there').length
    await until('answer to the follow-up', 30_000, async () => (await after.replies(chat)).length === 2, after.log)
    assert.equal(await asked(), 1)
  }))

  test('a message Claude had not read when the terminal took the chat is still answered after the hub is killed', { timeout: 150_000 }, () => withHub(() => {}, async (hub, restart, _store, dir) => {
    const chat = await begin(hub, 'PLEASE-HANG')
    await hub.said('working on it', 30_000, chat)
    await hub.act('tell', { key: chat, text: 'say are you there' })
    const terminal = await openInTerminal(dir, chat)
    assert.equal(terminal.took.cut, 'busy')
    const after = await restart(() => terminal.close())
    await until('second run, for the message the terminal held', 30_000, async () => (await after.replies(chat)).length === 2, after.log)
    const log = await after.get<{ entries: { kind: string; text?: string }[] }>(`/api/chat?key=${encodeURIComponent(chat)}`)
    assert.equal(log.entries.filter(e => e.kind === 'asked').at(-1)?.text, 'say are you there')
  }))

  test('runs a turn again after its process dies, and resumes one a restart cut', { timeout: 150_000 }, () => withHub(() => {}, async (hub, restart, _store, dir) => {
    const died = await begin(hub, 'PLEASE-DIE BILL-5')
    await hub.said('came back', 30_000, died)
    await until('the end of the second run', 20_000, async () => runsOf(dir, died).length === 4, () => JSON.stringify(runsOf(dir, died)))
    assert.deepEqual([runsOf(dir, died), booked(dir, died)], [['first', 'cut', 'rerun=exit', 'ok'], 5])
    const cut = await begin(hub, 'PLEASE-HANG')
    await hub.said('working on it', 30_000, cut)
    const again = await restart()
    await again.said('resumed after the restart', 30_000, cut)
  }))

  test('tells a rerun what was posted, and says so when the limit cuts it a second time', { timeout: 150_000 }, () => withHub(() => {}, async (hub, _restart, _store, dir) => {
    const key = await begin(hub, 'PLEASE-LIMIT BILL-7')
    await hub.said('posted part one', 30_000, key)
    const ledgers = openLedgers(dir)
    ledgers.add('posted', ['mac', '1.000', 'bot', key])
    ledgers.close()
    await hub.said('saw what was posted', 60_000, key)
    await until('notice of the second cut', 30_000, async () => JSON.stringify(await hub.get('/api/notes')).includes('usage limit cut its second run'), hub.log)
    assert.deepEqual([runsOf(dir, key), booked(dir, key)], [['first', 'usage_limit', 'rerun=limit', 'usage_limit'], 7])
  }))

  test('keeps a message it could not reach Claude with, and runs it again when the wait is over', { timeout: 150_000 }, () => withHub(() => {}, async (hub, restart, store, dir) => {
    const key = await begin(hub, 'PLEASE-DROP')
    const waits = () => Object.values((store().load('lost-runs') ?? {}) as Record<string, { at: number }>)
    await until('a kept run', 30_000, async () => waits().length === 1, hub.log)
    const again = await restart(stopped => stopped.save('lost-runs', Object.fromEntries(Object.entries(stopped.load('lost-runs') as object).map(([id, run]) => [id, { ...run, at: Date.now() }]))))
    await until('the retry', 60_000, async () => (await again.replies(key)).includes('came back online'), again.log)
    await until('the end of the retry', 20_000, async () => runsOf(dir, key).length === 4, () => JSON.stringify(runsOf(dir, key)))
    assert.deepEqual(runsOf(dir, key), ['first', 'offline', 'rerun=offline', 'ok'])
  }))

  test('forgets a retry that a person stops, so none of its words stay on disk', { timeout: 150_000 }, () => withHub(() => {}, async (hub, _restart, store) => {
    const key = await begin(hub, 'PLEASE-DROP')
    const kept = () => Object.keys((store().load('lost-runs') ?? {}) as object).length
    await until('a kept run', 30_000, async () => kept() === 1, hub.log)
    await hub.act('end', { key, cut: true })
    await until('the kept run gone', 10_000, async () => kept() === 0, hub.log)
  }))

  test('takes a one-time job that a person stops while it waits off the schedule', { timeout: 150_000 }, () => withHub(oneSessionOnly, async (hub, _restart, store) => {
    const busy = await begin(hub, 'PLEASE-HANG')
    await hub.said('working on it', 30_000, busy)
    store().addSchedule({ id: 'once1', key: 'mac:once', cron: '* * * * *', prompt: 'say once', recurring: false, fromOwner: true, created: Date.now() - 180_000, lastFired: 0 })
    await until('the job waiting for a slot', 90_000, async () => !!(store().load('once-tries') as Record<string, number> | undefined)?.once1, hub.log)
    assert.equal(store().schedules().length, 1)
    const stopped = await hub.act('end', { key: 'mac:once', cut: true })
    await until('the job off the schedule', 10_000, async () => store().schedules().length === 0, () => JSON.stringify(stopped) + hub.log())
  }))

  test('keeps a one-time job that was run by hand, which still fires at its own time', { timeout: 300_000 }, () => withHub(store => {
    store.seen('mac:once', { connector: 'mac', chat: 'once', kind: 'dm' }, 'the app', Date.now())
  }, async (hub, _restart, store) => {
    const due = new Date(Date.now() + 100_000)
    store().addSchedule({ id: 'later1', key: 'mac:once', cron: `${due.getMinutes()} ${due.getHours()} ${due.getDate()} ${due.getMonth() + 1} *`, prompt: 'say later', recurring: false, fromOwner: true, created: Date.now(), lastFired: 0 })
    const replied = async () => (await hub.replies('mac:once')).filter(r => r.includes('echo: say later')).length
    const asked = await hub.act('job', { id: 'later1', action: 'run' })
    assert.ok(!asked.refused, JSON.stringify(asked))
    await until('the run by hand', 30_000, async () => await replied() === 1, hub.log)
    assert.equal(store().schedules().length, 1)
    await until('the run at its own time', 200_000, async () => await replied() === 2, hub.log)
    await until('the job used up', 20_000, async () => store().schedules().length === 0, hub.log)
  }))

  test('a stop takes a waiting job in its own lane off the schedule, and leaves another thread its job', { timeout: 200_000 }, () => withHub(oneSessionOnly, async (hub, _restart, store) => {
    store().seen('mac:other', { connector: 'mac', chat: 'other', kind: 'dm' }, 'the app', Date.now())
    const busy = await begin(hub, 'PLEASE-HANG')
    await hub.said('working on it', 30_000, busy)
    for (const [id, key] of [['once1', 'mac:once'], ['once2', 'mac:other']] as const) store().addSchedule({ id, key, cron: '* * * * *', prompt: `say ${id}`, recurring: false, fromOwner: true, lane: true, created: Date.now() - 180_000, lastFired: 0 })
    await until('both jobs waiting for a slot', 90_000, async () => Object.keys((store().load('once-tries') ?? {}) as object).length === 2, hub.log)
    const stopped = await hub.act('end', { key: 'mac:once', cut: true })
    await until('the job off the schedule', 10_000, async () => !store().schedules().some(s => s.id === 'once1'), () => JSON.stringify(stopped) + hub.log())
    assert.deepEqual(store().schedules().map(s => s.id), ['once2'])
  }))

  test('a stop takes only the retry that waits, in its own thread', { timeout: 200_000 }, () => withHub(() => {}, async (hub, restart, store) => {
    const kept = () => Object.values((store().load('lost-runs') ?? {}) as Record<string, { key: string }>).map(r => r.key)
    const mine = await begin(hub, 'PLEASE-DROP STAY-BUSY'), other = await begin(hub, 'PLEASE-DROP')
    await until('both kept runs', 30_000, async () => kept().length === 2, hub.log)
    await hub.act('end', { key: other, cut: true })
    assert.deepEqual(kept(), [mine])
    const again = await restart(stopped => stopped.save('lost-runs', Object.fromEntries(Object.entries(stopped.load('lost-runs') as object).map(([id, run]) => [id, { ...run, at: Date.now() }]))))
    await until('the retry', 60_000, async () => (await again.replies(mine)).includes('retrying now'), again.log)
    const soft = await again.act('end', { key: mine, cut: false })
    assert.doesNotMatch(JSON.stringify(soft), /let go/)
    await again.act('end', { key: mine, cut: true })
    await until('no word of the cut retry on disk', 10_000, async () => kept().length === 0, again.log)
  }))

  test('does not say it removed or paused a one-time job whose run already waits for a session', { timeout: 200_000 }, () => withHub(oneSessionOnly, async (hub, _restart, store, dir) => {
    const busy = await begin(hub, 'PLEASE-HANG')
    await hub.said('working on it', 30_000, busy)
    store().addSchedule({ id: 'once1', key: 'mac:once', cron: '* * * * *', prompt: 'say once', recurring: false, fromOwner: true, created: Date.now() - 180_000, lastFired: 0 })
    await until('the job waiting for a slot', 90_000, async () => !!(store().load('once-tries') as Record<string, number> | undefined)?.once1, hub.log)
    assert.match(String((await hub.act('job', { id: 'once1', action: 'pause' })).refused), /waits for a session/)
    assert.match(removeFromTerminal(dir, 'once1'), /waits for a session/)
    assert.deepEqual([store().schedules().map(s => s.id), store().load('paused-jobs')], [['once1'], undefined])
  }))

  test('takes a one-time job off the schedule when the pause holds it, and says a message too old to replay', { timeout: 150_000 }, () => {
    const now = Date.now()
    return withHub(store => {
      store.save('limit-owed', owedUntil(now + 3600_000))
      store.seen('mac:once', { connector: 'mac', chat: 'once', kind: 'dm' }, 'the app', now)
      store.addSchedule({ id: 'r1', key: 'mac:once', cron: '* * * * *', prompt: 'remind', recurring: false, fromOwner: true, created: now - 180_000, lastFired: 0 })
      store.take('slack:C0TEST1:1.0', 'slack', '{}', now - 3600_000)
    }, async (hub, _restart, store) => {
      assert.equal((store().load('lost-messages') as unknown[]).length, 1)
      await until('the held job off the schedule', 90_000, async () => store().schedules().length === 0 && JSON.stringify(store().load('limit-owed')).includes('"r1"'), hub.log)
    })
  })
})
