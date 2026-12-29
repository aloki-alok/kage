import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Task } from '../../core/task.ts'
import { ownerJobs } from '../../hub/owner-jobs.ts'
import { needsWatch } from '../job-needs.ts'
import { monitorHealth } from '../monitor-health.ts'
import { scheduler } from '../scheduler.ts'
import { openStore } from '../store.ts'

const T0 = new Date('2026-11-03T10:00:30').getTime()
const minute = (n: number) => T0 + n * 60_000 + 5_000
const KEY = 'C1:5.5'
const DM = 'D1'
const HOUR = 60

function setup(o: { trusted?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-watch-'))
  const store = openStore(':memory:')
  store.seen(KEY, { connector: 'slack', chat: 'C1', thread: '5.5', kind: 'channel' }, '#ops', 0)
  const sent: Task[] = [], pings: string[] = [], dms: string[] = [], waits: string[] = [], state = { owner: true, patternMax: 200 }, shared: string[] = [], notes: string[] = []
  const make = () => scheduler({ hide: (s: string) => s,
    job: { end: () => {}, freshEvery: () => 0, carryCount: () => 0, carryChars: () => 0, laneDefault: () => true, posted: () => '', project: dir },
    store, failed: () => {}, deliver: (_key, task) => { sent.push(task); return 'sent' }, ready: () => 'ready', trusted: key => key === DM || o.trusted !== false,
    tripwires: () => ({ timeoutSec: 30, patternMax: state.patternMax }), ping: async (s, text) => { pings.push(`${s.id}: ${text}`); return true }, owner: async text => { if (state.owner) dms.push(text); return state.owner },
    pause: id => 'text' in jobs({ action: 'pause', id }), waiting: (_s, what) => { waits.push(what) },
  })
  const closed: string[] = []
  const t = { dir, store, sent, pings, dms, waits, state, shared, notes, closed, s: undefined as unknown as ReturnType<typeof make> }
  const jobs = ownerJobs({ store, dir, unpaused: s => { closed.push(s.id) }, tune: (key, id, change, now) => t.s.tune(key, id, change, now), jobs: { add: () => undefined, remove: (_k, id) => { store.removeSchedule(id) }, restore: s => store.addSchedule(s), hookUrl: () => undefined } })
  t.s = make()
  const script = (id: string) => {
    const file = `${dir}/${id}.sh`
    writeFileSync(file, `[ -f ${dir}/err-${id} ] && { cat ${dir}/err-${id} >&2; exit 255; }\necho steady\n`)
    return file
  }
  const add = (id: string, cron = '* * * * *') => assert.equal(t.s.add(KEY, { id, cron, prompt: 'say what changed', recurring: true, probe: { command: `sh ${script(id)}` } }, T0), undefined)
  const down = (id: string, why = `error of ${id}`) => writeFileSync(`${dir}/err-${id}`, why)
  const up = (id: string) => rmSync(`${dir}/err-${id}`, { force: true })
  const run = async (from: number, to: number) => { for (let n = from; n <= to; n++) { t.s.tick(minute(n)); await t.s.settled() } }
  store.seen(DM, { connector: 'slack', chat: 'D1', thread: '', kind: 'dm' }, 'your DM', 0)
  const needs = needsWatch({ store, placeOf: () => '#ops', shared: () => shared, probesOn: () => true, notify: async text => { notes.push(text); return true } })
  const needing = async (id: string, tool: string) => {
    assert.equal(t.s.add(KEY, { id, cron: '* * * * *', prompt: 'read', recurring: true }, T0), undefined)
    store.setNeeds(id, [tool])
    await needs.seen([])
  }
  return Object.assign(t, { make, jobs, add, down, up, run, script, needs, needing })
}

test('jobs that fail together each get their own note at once', async () => {
  const t = setup()
  for (const id of ['p1', 'p2', 'p3']) { t.add(id); t.down(id) }
  await t.run(1, 3)
  assert.deepEqual([t.pings.map(p => p.slice(0, 2)).sort(), t.dms], [['p1', 'p2', 'p3'], []])
})

const health = (t: ReturnType<typeof setup>, n: number) => {
  const notes: string[] = []
  monitorHealth(t.store, minute(n), 3, text => { notes.push(text); return true })
  return notes
}

test('a streak already told is raised again only once it has lasted a day', async () => {
  const t = setup()
  t.add('p1'); t.down('p1')
  await t.run(1, 9)
  assert.deepEqual(health(t, 10), [])
  await t.run(24 * HOUR + 10, 24 * HOUR + 10)
  assert.deepEqual(health(t, 24 * HOUR + 11), ['Job p1 failed 10 times in a row. Check the last error.'])
})

test('a refused job is paused after an hour with one message and no model turn', async () => {
  const t = setup()
  t.add('p1')
  await t.run(1, 1)
  writeFileSync(`${t.dir}/p1.sh`, 'echo changed\n')
  await t.run(2, 55)
  assert.deepEqual([t.pings, t.dms, t.waits, t.store.schedules().length], [[], [], [], 1])
  assert.deepEqual(health(t, 55), [])
  await t.run(56, 70)
  assert.deepEqual([t.store.schedules().length, t.sent.length, t.pings.length, t.waits.length, t.dms.length], [0, 0, 0, 1, 1])
  assert.equal(t.dms[0], t.waits[0])
  assert.match(t.dms[0]!, new RegExp(`^Job p1 is paused: [\\s\\S]*kage schedule resume p1[\\s\\S]*kage schedule tune p1 --probe 'sh ${t.dir}/p1\\.sh'`))
})

test('the steps in the message take a paused job back to running', async () => {
  const t = setup()
  t.add('p1')
  await t.run(1, 1)
  writeFileSync(`${t.dir}/p1.sh`, 'echo changed\n')
  await t.run(2, 70)
  const command = /--probe '([^']+)'/.exec(t.dms[0]!)![1]!
  const paused = t.store.load('paused-jobs') as Record<string, { state: object }>
  t.store.save('paused-jobs', { p1: { ...paused.p1, state: { ...paused.p1!.state, review: { print: 'old', asked: 1 } } } })
  assert.match((t.jobs({ action: 'resume', id: 'p1' }) as { text: string }).text, /Resumed p1/)
  assert.equal(t.store.jobState('p1').review, undefined)
  assert.match((t.jobs({ action: 'tune', id: 'p1', change: { command } }) as { text: string }).text, /Tuned p1/)
  await t.run(71, 150)
  const state = t.store.jobState('p1')
  assert.deepEqual([t.store.schedules().length, state.refused, state.dead, t.dms.length], [1, undefined, undefined, 1])
})

test('a file put back within the hour keeps the job, even before its next check', async () => {
  const t = setup()
  t.add('p1')
  await t.run(1, 1)
  writeFileSync(`${t.dir}/p1.sh`, 'echo changed\n')
  await t.run(2, 3)
  t.store.tuneSchedule('p1', '0 0 1 1 *', t.store.schedules()[0]!.trigger!, false)
  t.script('p1')
  await t.run(4, 90)
  assert.deepEqual([t.store.schedules().length, t.dms, t.waits, t.store.jobState('p1').dead], [1, [], [], undefined])
})

test('a job whose target is down, and a healthy rare one, are never paused', async () => {
  const t = setup()
  t.add('p1'); t.add('p2', '0 0 1 1 *'); t.down('p1')
  await t.run(1, 90)
  assert.deepEqual([t.store.schedules().length, t.waits], [2, []])
})

const BANK = [{ name: 'bank', status: 'connected', tools: [{ name: 'read' }] }]

test('a job with none of its tools gets one message, the pause, with no model turn', async () => {
  const t = setup({ trusted: false })
  await t.needing('p1', 'mcp__bank__read')
  await t.needing('p2', 'mcp__bank__read')
  await t.run(1, 55)
  assert.deepEqual([t.store.schedules().length, t.notes, t.dms], [2, [], []])
  await t.run(56, 70)
  assert.deepEqual([t.store.schedules().length, t.sent.length, t.notes.length, t.dms.length], [0, 0, 0, 2])
})

test('a tool that can be shared: share it, resume, and the job runs', async () => {
  const t = setup({ trusted: false })
  await t.needing('p1', 'mcp__bank__read')
  await t.run(1, 70)
  assert.match(t.dms[0]!, /add mcp__bank__read to sharedTools[\s\S]*kage schedule resume p1`\.$/)
  t.shared.push('mcp__bank__read')
  t.jobs({ action: 'resume', id: 'p1' })
  await t.needs.seen(BANK)
  await t.run(71, 150)
  assert.ok(t.sent.length, 'the job runs a turn')
  assert.deepEqual([t.store.schedules().length, t.dms.length, t.closed], [1, 1, ['p1']])
})

test('a tool that cannot be shared: remove the job, set it up from your own DM, and it runs', async () => {
  const t = setup({ trusted: false })
  await t.needing('p1', 'mcp__claude_ai_Gmail__search_threads')
  await t.run(1, 70)
  assert.match(t.dms[0]!, /sharedTools cannot open it[\s\S]*kage schedule view p1[\s\S]*kage schedule rm p1[\s\S]*from your own DM/)
  assert.doesNotMatch(t.dms[0]!, /resume/)
  assert.deepEqual(t.jobs({ action: 'rm', id: 'p1' }), { text: 'Removed p1.' })
  assert.deepEqual(t.closed, ['p1'])
  assert.equal(t.s.add(DM, { id: 'p2', cron: '* * * * *', prompt: 'read', recurring: true }, minute(70)), undefined)
  t.store.setNeeds('p2', ['mcp__claude_ai_Gmail__search_threads'])
  await t.needs.seen([])
  await t.run(71, 150)
  assert.ok(t.sent.length, 'the new job runs a turn')
  assert.deepEqual([t.store.schedules().length, t.dms.length], [1, 1])
})

test('a refused ignore pattern: resume, give a pattern that passes, and the job runs', async () => {
  const t = setup()
  assert.equal(t.s.add(KEY, { id: 'p1', cron: '* * * * *', prompt: 'say what changed', recurring: true, probe: { command: `sh ${t.script('p1')}`, ignore: ['abcdefgh'] } }, T0), undefined)
  await t.run(1, 1)
  t.state.patternMax = 4
  await t.run(2, 70)
  assert.match(t.dms[0]!, /kage schedule resume p1[\s\S]*kage schedule tune p1 --ignore '<pattern>'/)
  t.jobs({ action: 'resume', id: 'p1' })
  assert.deepEqual(t.jobs({ action: 'tune', id: 'p1', change: { ignore: ['ab'] } }), { text: 'Tuned p1.' })
  await t.run(71, 150)
  assert.deepEqual([t.store.schedules().length, t.store.jobState('p1').refused, t.dms.length], [1, undefined, 1])
})

const refused = async (t: ReturnType<typeof setup>) => {
  t.add('p1')
  await t.run(1, 1)
  writeFileSync(`${t.dir}/p1.sh`, 'echo changed\n')
}

test('a pause message that did not go through is sent again an hour later, and the job waits for it', async () => {
  const t = setup()
  await refused(t)
  t.state.owner = false
  await t.run(2, 70)
  assert.deepEqual([t.store.schedules().length, t.waits], [1, []])
  t.state.owner = true
  await t.run(71, 130)
  assert.deepEqual([t.store.schedules().length, t.dms.length, t.waits.length], [0, 1, 1])
})

test('a resumed job that is still broken is not reported as stopped a second time', async () => {
  const t = setup()
  await refused(t)
  await t.run(2, 70)
  t.jobs({ action: 'resume', id: 'p1' })
  assert.deepEqual(health(t, 71), [])
})

test('a tuned job gets the full hour again when it breaks once more', async () => {
  const t = setup()
  await refused(t)
  await t.run(2, 50)
  assert.deepEqual(t.jobs({ action: 'tune', id: 'p1', change: { command: `sh ${t.dir}/p1.sh` } }), { text: 'Tuned p1.' })
  assert.deepEqual(t.store.jobState('p1'), { fails: 0 })
  writeFileSync(`${t.dir}/p1.sh`, 'echo changed again\n')
  await t.run(51, 100)
  assert.equal(t.store.schedules().length, 1)
})

test('a refused job that can no longer be paused is still reported as stopped', async () => {
  const t = setup()
  await refused(t)
  await t.run(2, 3)
  t.add('p2', '0 0 1 1 *')
  t.store.setJobState('p2', { fails: 0, shadow: { of: 'p1' } as never })
  await t.run(4, 5)
  assert.deepEqual(health(t, 6), ['Job p1 stopped. Review its changed or missing files.'])
})

test('a resumed job gets the full hour again before it is paused a second time', async () => {
  const t = setup()
  t.add('p1')
  await t.run(1, 1)
  writeFileSync(`${t.dir}/p1.sh`, 'echo changed\n')
  await t.run(2, 70)
  t.jobs({ action: 'resume', id: 'p1' })
  await t.run(71, 100)
  assert.deepEqual([t.store.schedules().length, t.dms.length], [1, 1])
  await t.run(101, 140)
  assert.deepEqual([t.store.schedules().length, t.dms.length], [0, 2])
})

test('a toolless job resumed with nothing changed gets the full hour again', async () => {
  const t = setup({ trusted: false })
  await t.needing('p1', 'mcp__bank__read')
  await t.run(1, 140)
  t.jobs({ action: 'resume', id: 'p1' })
  await t.run(141, 170)
  assert.deepEqual([t.store.schedules().length, t.dms.length], [1, 1])
  await t.run(171, 210)
  assert.deepEqual([t.store.schedules().length, t.dms.length], [0, 2])
})
