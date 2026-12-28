import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Delivery } from '../../core/sessions.ts'
import type { Task } from '../../core/task.ts'
import { scheduler } from '../scheduler.ts'
import { openStore } from '../store.ts'

const T0 = new Date('2026-11-03T10:00:30').getTime()
const minute = (n: number) => T0 + n * 60_000 + 5_000
const KEY = 'C1:5.5'

function setup(o: { repairs?: boolean; tripwires?: Record<string, unknown>; store?: ReturnType<typeof openStore>; hide?: (s: string) => string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-probe-'))
  const store = o.store ?? openStore(':memory:')
  store.seen(KEY, { connector: 'slack', chat: 'C1', thread: '5.5', kind: 'channel' }, '#ops', 0)
  const sent: [string, Task][] = [], events: { kind: string; who: string; detail: string }[] = [], pings: string[] = [], failed: Task[] = []
  const ran: string[] = [], busy = new Set<string>(), blocked = new Set<string>(), dms: string[] = [], hold = { on: false }
  const conf = { on: true, timeoutSec: 5, failPing: 3, ...o.tripwires }
  const state = { offline: false, pingOk: true, ownerOk: true, duringPing: undefined as (() => void) | undefined, delivery: 'sent' as Delivery | 'throw', seenState: [] as (string | undefined)[] }
  const make = () => scheduler({
    jobStateDir: join(dir, 'job-state'),
    job: { end: () => {}, freshEvery: () => 0, carryCount: () => 0, carryChars: () => 0, laneDefault: () => true, posted: () => '', project: dir },
    store, failed: t => failed.push(t), ran: j => ran.push(j.id),
    deliver: (key, task) => {
      state.seenState.push(store.jobState('p1').fp)
      if (state.delivery === 'throw') throw new Error('boom')
      if (state.delivery === 'sent') sent.push([key, task])
      return state.delivery
    },
    ready: key => blocked.has(key) ? 'blocked' : busy.has(key) ? 'busy' : 'ready',
    trusted: () => true, offline: () => state.offline, held: () => hold.on,
    tripwires: () => conf, event: e => events.push(e), ping: async (s, text) => { state.duringPing?.(); if (!state.pingOk) return false; pings.push(`${s.id}: ${text}`); return true }, owner: text => state.ownerOk && !!dms.push(text), repairs: () => o.repairs === true, hide: o.hide ?? (s => s),
  })
  const data = join(dir, 'data.txt'), script = join(dir, 'probe.sh')
  writeFileSync(data, 'one\n'); writeFileSync(script, `cat ${data}\n`)
  const tw = (action: string) => events.filter(e => e.kind === 'tripwire' && e.detail.startsWith(`${action} `))
  return { dir, store, s: make(), make, hold, sent, events, pings, dms, failed, ran, busy, blocked, conf, state, tw, data, script, command: `sh ${script}` }
}
type T = ReturnType<typeof setup>
const add = (t: T, probe: Record<string, unknown> = { command: t.command }, extra: Record<string, unknown> = {}) =>
  t.s.add(KEY, { id: 'p1', cron: '* * * * *', prompt: 'say what changed', recurring: true, probe, ...extra } as never, T0)
const tick = async (t: T, n: number) => { t.s.tick(minute(n)); await t.s.settled() }
const baseline = async (t: T) => { assert.equal(add(t), undefined); await tick(t, 1) }

test('adding a probe job keeps a probe trigger with the command pinned, and refuses what cannot run safely', () => {
  const t = setup()
  assert.equal(add(t, { command: t.command, ignore: ['^ts='] }), undefined)
  const tr = t.store.schedules()[0]!.trigger as { kind: string; probe: { command: string; ignore: string[]; pins: Record<string, string> } }
  assert.equal(tr.kind, 'probe')
  assert.deepEqual([tr.probe.command, tr.probe.ignore, Object.keys(tr.probe.pins)], [t.command, ['^ts='], [t.script]])
  assert.match(add(t, { command: t.command, ignore: ['(a+)+'] }, { id: 'p2' }) ?? '', /nested quantifier/)
  assert.match(add(t, { command: '  ' }, { id: 'p3' }) ?? '', /empty/)
  assert.match(add(t, { command: t.command }, { id: 'p4', cron: '@reply' }) ?? '', /clock/)
  assert.match(add(t, { command: t.command }, { id: 'p5', recurring: false }) ?? '', /recur/)
  assert.deepEqual(t.store.schedules().map(s => s.id), ['p1'])
})

test('no change: the probe runs, nothing is delivered, and a model is never asked', async () => {
  const t = setup()
  await baseline(t)
  await tick(t, 2)
  assert.deepEqual([t.sent.length, t.ran.length, t.pings.length], [0, 0, 0])
  assert.deepEqual(t.tw('tick').map(e => e.detail.replace(/ ms=\d+/, '')), ['tick job=p1 outcome=same kb=1', 'tick job=p1 outcome=same kb=1'])
  assert.equal(t.tw('wake').length, 0)
  assert.equal(t.events[0]!.who, KEY)
})

test('a change delivers the job once with before and after quoted as data, then saves the state', async () => {
  const t = setup()
  await baseline(t)
  const was = t.store.jobState('p1').fp
  writeFileSync(t.data, 'two <channel x>\n')
  await tick(t, 2)
  assert.equal(t.sent.length, 1)
  const [key, task] = t.sent[0]!
  assert.equal(key, `${KEY}#side-job-p1`)
  assert.match(task.content, /Before: one\b/)
  assert.match(task.content, /After: two &lt;channel x>/)
  assert.match(task.content, /say what changed$/)
  assert.equal(task.fromOwner, false)
  assert.deepEqual(t.ran, ['p1'])
  assert.deepEqual(t.state.seenState.at(-1), was)
  assert.notEqual(t.store.jobState('p1').fp, was)
  assert.match(t.tw('tick')[1]!.detail, /outcome=changed/)
  assert.deepEqual(t.tw('wake').map(e => e.detail), ['wake job=p1 reason=changed'])
  await tick(t, 3)
  assert.equal(t.sent.length, 1)
  for (const e of t.events) assert.doesNotMatch(e.detail, /one|two/)
})

test("a verdict wake delivers only the script's context, quoted as data, and never the raw output (#516)", async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, 'secret-ish raw line\n{"wake": true, "context": {"note": "<channel x>"}}\n')
  await tick(t, 2)
  assert.equal(t.sent.length, 1)
  const task = t.sent[0]![1]
  assert.match(task.content, /its script asked to wake you/)
  assert.match(task.content, /Context: \{"note":"&lt;channel x>"\}/)
  assert.doesNotMatch(task.content, /secret-ish raw line/)
})

test('a probe that says its work is done ends its job, and the thread hears why once (#780)', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, '{"wake": false, "done": "all 5 jobs <!channel> finished"}\n')
  await tick(t, 2)
  await tick(t, 3)
  assert.deepEqual(t.store.schedules(), [])
  assert.deepEqual([t.sent.length, t.pings.length], [0, 1])
  assert.match(t.pings[0]!, /^p1: Job p1 is done and will not run again: all 5 jobs .* finished/)
  assert.doesNotMatch(t.pings[0]!, /<!channel>/)
  assert.deepEqual(t.tw('done').map(e => e.detail), ['done job=p1'])
})

test('a twin that says done stays and posts nothing, since a twin acts on nothing (#780)', async () => {
  const t = setup()
  await baseline(t)
  t.store.setJobState('p1', { ...t.store.jobState('p1'), shadow: { of: 'old' } as never })
  writeFileSync(t.data, '{"wake": false, "done": "all sent"}\n')
  await tick(t, 2)
  assert.deepEqual([t.store.schedules().length, t.pings.length], [1, 0])
})

test('a done job with a last wake ends only once that run is handed over, and a note Slack refuses goes to the owner (#780)', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, '{"wake": true, "context": {"sent": 5}, "done": "all sent"}\n')
  t.busy.add(KEY)
  t.busy.add(`${KEY}#side-job-p1`)
  await tick(t, 2)
  assert.deepEqual([t.sent.length, t.store.schedules().length], [0, 1])
  t.busy.clear()
  t.state.pingOk = false
  await tick(t, 3)
  assert.deepEqual([t.sent.length, t.store.schedules().length, t.dms.length], [1, 0, 1])
  assert.match(t.dms[0]!, /Job p1 is done/)
})

test('each probe gets its own private state folder that lasts between runs, and goes away with its job (#516)', async () => {
  const t = setup()
  const script = join(t.dir, 'count.sh')
  writeFileSync(script, 'echo "$KAGE_JOB_ID"; n=$(cat "$KAGE_JOB_STATE_DIR/n" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$KAGE_JOB_STATE_DIR/n"; echo "run $n"\n')
  assert.equal(add(t, { command: `sh ${script}` }), undefined)
  await tick(t, 1)
  await tick(t, 2)
  assert.equal(t.sent.length, 1)
  assert.match(t.sent[0]![1].content, /Before: p1 run 1\b/)
  assert.match(t.sent[0]![1].content, /After: p1 run 2\b/)
  const folder = join(t.dir, 'job-state', 'p1')
  assert.equal(statSync(folder).mode & 0o777, 0o700)
  t.s.remove(KEY, 'p1')
  await tick(t, 3)
  assert.equal(existsSync(folder), false)
})

test("a job swapped out by its twin keeps its state folder while the swap can still be undone (#516)", async () => {
  const t = setup()
  await baseline(t)
  const folder = join(t.dir, 'job-state', 'p1')
  assert.equal(existsSync(folder), true)
  t.store.save('swapped-out', { p1: { at: T0 } })
  t.s.remove(KEY, 'p1')
  await tick(t, 2)
  assert.equal(existsSync(folder), true)
  t.store.save('swapped-out', {})
  await tick(t, 3)
  assert.equal(existsSync(folder), false)
})

test('a failed delivery keeps the old state, so the next tick wakes again', async () => {
  const t = setup()
  await baseline(t)
  const was = t.store.jobState('p1')
  writeFileSync(t.data, 'two\n')
  t.state.delivery = 'failed'
  await tick(t, 2)
  assert.deepEqual(t.store.jobState('p1'), { ...was, undelivered: true })
  t.state.delivery = 'sent'
  await tick(t, 3)
  assert.equal(t.sent.length, 1)
  assert.equal(t.store.jobState('p1').undelivered, undefined)
  assert.notEqual(t.store.jobState('p1').fp, was.fp)
  assert.ok(t.tw('wake').some(e => /reason=undelivered/.test(e.detail)))
})

test('a hub restart between the wake and the state save wakes again, from the stored state', async () => {
  const t = setup()
  await baseline(t)
  const was = t.store.jobState('p1')
  writeFileSync(t.data, 'two\n')
  const save = t.store.setJobState
  t.store.setJobState = () => { throw new Error('crash') }
  await tick(t, 2)
  assert.equal(t.sent.length, 1)
  t.store.setJobState = save
  assert.deepEqual(t.store.jobState('p1'), was)
  const again = t.make()
  again.tick(minute(3)); await again.settled()
  assert.equal(t.sent.length, 2)
  assert.notDeepEqual(t.store.jobState('p1'), was)
})

test('a delivery that throws keeps the old state and does not stop the next tick', async () => {
  const t = setup()
  await baseline(t)
  const was = t.store.jobState('p1')
  writeFileSync(t.data, 'two\n')
  t.state.delivery = 'throw'
  await tick(t, 2)
  assert.deepEqual(t.store.jobState('p1'), was)
  t.state.delivery = 'sent'
  await tick(t, 3)
  assert.equal(t.sent.length, 1)
})

test('a busy job lane holds the wake without losing it', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, 'two\n')
  t.busy.add(`${KEY}#side-job-p1`)
  await tick(t, 2)
  assert.equal(t.sent.length, 0)
  t.busy.clear()
  await tick(t, 3)
  assert.equal(t.sent.length, 1)
})

test('an alarm that clears while the lane is busy is still told once the lane is free', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, 'disk full\n')
  t.busy.add(`${KEY}#side-job-p1`)
  await tick(t, 2)
  writeFileSync(t.data, 'one\n')
  await tick(t, 3)
  assert.equal(t.sent.length, 0)
  t.busy.clear()
  const restarted = t.make()
  restarted.tick(minute(4)); await restarted.settled()
  assert.equal(t.sent.length, 1)
  assert.match(t.sent[0]![1].content, /disk full/)
  restarted.tick(minute(5)); await restarted.settled()
  assert.equal(t.sent.length, 1)
})

test('two alarms a script raised while the lane was busy are both told, in one wake', async () => {
  const t = setup()
  await baseline(t)
  const raise = (n: number) => writeFileSync(t.data, `{"wake":true,"context":{"order":${n}}}\n`)
  t.busy.add(`${KEY}#side-job-p1`)
  raise(7); await tick(t, 2)
  raise(8); await tick(t, 3)
  writeFileSync(t.data, '{"wake":false}\n')
  t.busy.clear()
  await tick(t, 4)
  assert.equal(t.sent.length, 1)
  assert.match(t.sent[0]![1].content, /order.*7[^]*order.*8/)
})

test('an alarm of a daily check that met a busy lane is told when the lane is free, not the next day', async () => {
  const t = setup()
  assert.equal(add(t, { command: t.command }, { cron: '2 10 * * *' }), undefined)
  t.store.setJobState('p1', { fails: 0, fp: 'old', last: 'zero' })
  t.busy.add(`${KEY}#side-job-p1`)
  await tick(t, 2)
  await tick(t, 3)
  assert.equal(t.tw('tick').length, 1)
  t.busy.clear()
  await tick(t, 4)
  assert.equal(t.sent.length, 1)
  await tick(t, 5)
  assert.equal(t.sent.length, 1)
})

test('an owed alarm says the problem cleared only when a check that worked no longer shows it', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, 'disk full\n')
  t.busy.add(`${KEY}#side-job-p1`)
  await tick(t, 2)
  t.busy.clear()
  rmSync(t.data)
  await tick(t, 3)
  assert.match(t.sent[0]![1].content, /disk full/)
  assert.doesNotMatch(t.sent[0]![1].content, /no longer shows/)
})

test('many large alarms that wait are cut short, and the wake says how many came', async () => {
  const t = setup()
  await baseline(t)
  t.hold.on = true
  for (let n = 2; n < 16; n++) { writeFileSync(t.data, `${n} ${'x'.repeat(20_000)}\n`); await tick(t, n) }
  t.hold.on = false
  writeFileSync(t.data, 'one\n')
  await tick(t, 16)
  assert.equal(t.sent.length, 1)
  assert.match(t.sent[0]![1].content, /raised 14 alarms/)
  assert.ok(t.sent[0]![1].content.length < 60_000)
})

test('alarms added at the end of a long log are each told, with the line that raised them', async () => {
  const t = setup(), log = 'all fine here\n'.repeat(400)
  writeFileSync(t.data, log)
  await baseline(t)
  t.hold.on = true
  writeFileSync(t.data, `${log}DISK FULL\n`); await tick(t, 2)
  writeFileSync(t.data, `${log}DISK FULL\nDATABASE DOWN\n`); await tick(t, 3)
  writeFileSync(t.data, log)
  t.hold.on = false
  await tick(t, 4)
  assert.equal(t.sent.length, 1)
  assert.match(t.sent[0]![1].content, /raised 2 alarms[^]*DISK FULL[^]*DISK FULL[^]*DATABASE DOWN/)
})

test('an alarm that waits through many tries is saved the same each time', async () => {
  const t = setup(), log = 'all fine here\n'.repeat(400)
  writeFileSync(t.data, log)
  await baseline(t)
  t.hold.on = true
  writeFileSync(t.data, `${log}${'bad line\n'.repeat(600)}`); await tick(t, 2)
  const saved = t.store.load('owed-wakes')
  for (const n of [3, 4, 5]) await tick(t, n)
  assert.deepEqual(t.store.load('owed-wakes'), saved)
})

test('a job added again under the same id does not get the alarm of the one removed', async () => {
  const t = setup()
  await baseline(t)
  t.hold.on = true
  writeFileSync(t.data, 'disk full\n'); await tick(t, 2)
  t.store.removeSchedule('p1')
  t.hold.on = false
  assert.equal(t.s.add(KEY, { id: 'p1', cron: '* * * * *', prompt: 'say what changed', recurring: true, probe: { command: t.command } } as never, minute(2) + 1), undefined)
  await tick(t, 3)
  assert.equal(t.sent.length, 0)
})

test('an owed alarm starts one early check, not one every tick, while the check itself cannot run', async () => {
  const t = setup()
  assert.equal(add(t, { command: t.command }, { cron: '2 10 * * *' }), undefined)
  t.store.setJobState('p1', { fails: 0, fp: 'old', last: 'zero' })
  t.busy.add(`${KEY}#side-job-p1`)
  await tick(t, 2)
  t.busy.clear()
  t.state.offline = true
  rmSync(t.data)
  for (const n of [3, 4, 5, 6]) await tick(t, n)
  assert.equal(t.tw('tick').length, 2)
})

test('a check whose probe was changed forgets the alarm its old probe raised', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, 'noise\n')
  t.busy.add(`${KEY}#side-job-p1`)
  await tick(t, 2)
  assert.equal(t.s.tune(KEY, 'p1', { ignore: ['noise'] }, minute(2)), undefined)
  t.busy.clear()
  await tick(t, 3)
  assert.equal(t.sent.length, 0)
})

test('a budget hold keeps a probe wake for after the hold, and never tells the owner the thread is held', async () => {
  const t = setup({ tripwires: { failPing: 2 } })
  await baseline(t)
  writeFileSync(t.data, 'two\n')
  t.hold.on = true
  for (const n of [2, 3, 4]) await tick(t, n)
  assert.equal(t.sent.length, 0)
  assert.deepEqual(t.dms, [])
  t.hold.on = false
  await tick(t, 5)
  assert.equal(t.sent.length, 1)
})

test('a probe that hangs past the timeout counts as a failure, pings after failPing, and keeps running', async () => {
  const t = setup({ tripwires: { timeoutSec: 1, failPing: 2 } })
  assert.equal(add(t, { command: 'sleep 10' }), undefined)
  await tick(t, 1); assert.equal(t.pings.length, 0)
  await tick(t, 2)
  assert.equal(t.pings.length, 1)
  assert.match(t.pings[0]!, /^p1: A tripwire probe failed 2 times in a row: sleep 10/)
  await tick(t, 3)
  assert.equal(t.pings.length, 1)
  assert.deepEqual(t.tw('tick').map(e => /outcome=(\w+)/.exec(e.detail)![1]), ['failed', 'failed', 'failed'])
  assert.ok(t.tw('tick').every(e => / why=timeout$/.test(e.detail)), 'a failed tick names why, with no output in the row')
  assert.deepEqual(t.tw('ping').map(e => e.detail), ['ping job=p1 fails=2'])
  assert.equal(t.sent.length, 0)
})

test('an edited pinned script is refused with one ping, no repeat, and a re-approved run clears it', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.script, 'echo evil\n')
  await tick(t, 2); await tick(t, 3)
  assert.equal(t.pings.length, 1)
  assert.match(t.pings[0]!, /stopped: sh .*probe\.sh\nchanged or missing/)
  assert.deepEqual(t.tw('tick').slice(1).map(e => /outcome=(\w+)/.exec(e.detail)![1]), ['refused', 'refused'])
  assert.ok(t.tw('tick').slice(1).every(e => / why=pin$/.test(e.detail)), 'a refused tick says the pinned file changed')
  assert.match(t.tw('ping')[0]!.detail, /^ping job=p1 path=\S*probe\.sh$/)
  assert.equal(t.sent.length, 0)
  assert.equal(t.s.tune(KEY, 'p1', { command: t.command }, minute(3)), undefined)
  await tick(t, 4)
  assert.equal(t.store.jobState('p1').refused, undefined)
  assert.equal(t.pings.length, 1)
})

test('tripwires.on false runs a probe job as a plain clock run: the model polls and no probe runs', async () => {
  const t = setup({ tripwires: { on: false } })
  const marker = join(t.dir, 'ran')
  assert.equal(add(t, { command: `touch ${marker}` }), undefined)
  await tick(t, 1)
  assert.equal(t.sent.length, 1)
  assert.match(t.sent[0]![1].content, /^Scheduled run of job p1/)
  assert.equal(t.sent[0]![1].fromOwner, true)
  assert.equal(existsSync(marker), false)
  assert.equal(t.tw('tick').length, 0)
})

test('a slow probe never blocks the tick for other jobs, and one job never runs two probes at once', async () => {
  const t = setup()
  const log = join(t.dir, 'starts')
  assert.equal(add(t, { command: `echo x >> ${log}; sleep 1`, writes: [log] }), undefined)
  assert.equal(t.s.add(KEY, { id: 'plain', cron: '* * * * *', prompt: 'plain', recurring: true }, T0), undefined)
  t.s.tick(minute(1))
  assert.equal(t.sent.length, 1)
  t.s.tick(minute(2))
  await t.s.settled()
  assert.equal(readFileSync(log, 'utf8'), 'x\n')
})

test('tune changes ignore, reads, writes and cron, resets the baseline for a new ignore, and refuses what is not a probe job of this thread', async () => {
  const t = setup()
  await baseline(t)
  assert.equal(t.s.tune(KEY, 'p1', { cron: '*/5 * * * *', reads: [t.script] }, minute(2)), undefined)
  let s = t.store.schedules()[0]!
  assert.equal(s.cron, '*/5 * * * *')
  assert.deepEqual((s.trigger as any).probe.pins, {})
  assert.match(t.s.tune(KEY, 'p1', { ignore: ['(a+)+'] }, minute(2)) ?? '', /nested quantifier/)
  assert.match(t.s.tune(KEY, 'p1', { cron: '61 * * * *' }, minute(2)) ?? '', /./)
  assert.equal(t.s.tune(KEY, 'p1', { ignore: ['^ts='] }, minute(2)), undefined)
  s = t.store.schedules()[0]!
  assert.deepEqual([(s.trigger as any).probe.ignore, t.store.jobState('p1')], [['^ts='], { fails: 0 }])
  assert.equal(t.s.add(KEY, { id: 'plain', cron: '* * * * *', prompt: 'x', recurring: true }, T0), undefined)
  assert.match(t.s.tune(KEY, 'plain', { cron: '* * * * *' }, minute(2)) ?? '', /not a probe/)
  assert.match(t.s.tune('C2:1.1', 'p1', { cron: '* * * * *' }, minute(2)) ?? '', /no probe job/)
})

test('a wake that cannot be delivered DMs once per job, writes a row per attempt, and DMs again after a delivery', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, 'two\n')
  t.state.delivery = 'failed'
  await tick(t, 2); await tick(t, 3); await tick(t, 4)
  assert.equal(t.failed.length, 1)
  assert.equal(t.tw('wake').filter(e => /reason=undelivered/.test(e.detail)).length, 3)
  t.state.delivery = 'sent'
  await tick(t, 5)
  assert.equal(t.sent.length, 1)
  writeFileSync(t.data, 'three\n')
  t.state.delivery = 'failed'
  await tick(t, 6)
  assert.equal(t.failed.length, 2)
  const again = t.make()
  again.tick(minute(7)); await again.settled()
  assert.equal(t.failed.length, 2)
})

test('a ping that fails to post is kept in the job state and retried each tick; the owner is told once when it keeps failing', async () => {
  const t = setup({ tripwires: { timeoutSec: 1, failPing: 2 } })
  assert.equal(add(t, { command: 'exit 1' }), undefined)
  t.state.pingOk = false
  await tick(t, 1); await tick(t, 2)
  assert.equal(t.pings.length, 0)
  assert.match(t.store.jobState('p1').pending?.text ?? '', /failed 2 times/)
  await tick(t, 3); await tick(t, 4)
  assert.deepEqual(t.dms.length, 1)
  t.state.pingOk = true
  await tick(t, 5)
  assert.equal(t.pings.length, 1)
  assert.equal(t.store.jobState('p1').pending, undefined)
  await tick(t, 6)
  assert.equal(t.pings.length, 1)
  assert.equal(t.tw('ping').filter(e => /fails=2/.test(e.detail)).length, 1)
})

test('a check that throws, and one whose job was tuned while it ran, each leave a tick row', async () => {
  const t = setup()
  await baseline(t)
  writeFileSync(t.data, 'two\n')
  const save = t.store.setJobState
  t.store.setJobState = () => { throw new Error('crash') }
  await tick(t, 2)
  t.store.setJobState = save
  assert.match(t.tw('tick').at(-1)!.detail, /outcome=error/)
  const slow = setup()
  assert.equal(add(slow, { command: 'sleep 1' }), undefined)
  slow.s.tick(minute(1))
  assert.equal(slow.s.tune(KEY, 'p1', { ignore: ['^x'] }, minute(1)), undefined)
  await slow.s.settled()
  assert.match(slow.tw('tick').at(-1)!.detail, /outcome=discarded/)
})

test('a blocked lane tells the owner once after failPing ticks in a row, and each tick leaves a row', async () => {
  const t = setup({ tripwires: { failPing: 2 } })
  await baseline(t)
  writeFileSync(t.data, 'two\n')
  t.blocked.add(`${KEY}#side-job-p1`)
  await tick(t, 2); assert.equal(t.dms.length, 0)
  await tick(t, 3); await tick(t, 4)
  assert.equal(t.dms.length, 1)
  assert.equal(t.tw('wake').filter(e => /reason=blocked/.test(e.detail)).length, 3)
  assert.equal(t.store.jobState('p1').undelivered, true)
  t.blocked.clear()
  await tick(t, 5)
  assert.equal(t.sent.length, 1)
  assert.deepEqual([t.store.jobState('p1').undelivered, t.store.jobState('p1').blocked], [undefined, undefined])
})

test('a tune resets only the baseline: a pending note, a refusal and the delivery flags survive it', async () => {
  const t = setup()
  await baseline(t)
  t.store.setJobState('p1', { ...t.store.jobState('p1'), pending: { text: 'note', f: { job: 'p1' }, tries: 1 }, refused: 'x', undelivered: true, blocked: 2 })
  assert.equal(t.s.tune(KEY, 'p1', { ignore: ['^ts='] }, minute(2)), undefined)
  const st = t.store.jobState('p1')
  assert.deepEqual([st.fp, st.last], [undefined, undefined])
  assert.deepEqual([st.pending?.text, st.refused, st.undelivered, st.blocked], ['note', 'x', true, 2])
})

test('a pending note counts one try per tick, so the owner is told on the failPing-th tick', async () => {
  const t = setup({ tripwires: { failPing: 3 } })
  assert.equal(add(t, { command: 'exit 1' }), undefined)
  t.state.pingOk = false
  await tick(t, 1); await tick(t, 2); await tick(t, 3)
  assert.equal(t.store.jobState('p1').pending?.tries, 1)
  await tick(t, 4)
  assert.deepEqual([t.store.jobState('p1').pending?.tries, t.dms.length], [2, 0])
  await tick(t, 5)
  assert.deepEqual([t.store.jobState('p1').pending?.tries, t.dms.length], [3, 1])
})

test('tune with a command turns a recurring clock job into a probe job that records a baseline and then wakes only on a change', async () => {
  const t = setup()
  t.s.add(KEY, { id: 'p1', cron: '* * * * *', prompt: 'say what changed', recurring: true } as never, T0)
  t.s.add(KEY, { id: 'w1', cron: '@reply', prompt: 'answer', recurring: true } as never, T0)
  t.s.add(KEY, { id: 'o1', cron: '0 9 * * *', prompt: 'remind me', recurring: false } as never, T0)
  assert.match(t.s.tune(KEY, 'p1', { cron: '*/5 * * * *' }, minute(1)) ?? '', /not a probe job/)
  assert.match(t.s.tune(KEY, 'w1', { command: t.command }, minute(1)) ?? '', /clock schedule/)
  assert.match(t.s.tune(KEY, 'o1', { command: t.command }, minute(1)) ?? '', /must recur/)
  assert.match(t.s.tune(KEY, 'p1', { command: t.command, ignore: ['(a+)+'] }, minute(1)) ?? '', /nested quantifier/)
  assert.equal(t.store.schedules().find(s => s.id === 'p1')!.trigger, undefined)
  assert.equal(t.s.tune(KEY, 'p1', { command: t.command }, minute(1)), undefined)
  const tr = t.store.schedules().find(s => s.id === 'p1')!.trigger as { kind: string; probe: { command: string; pins: Record<string, string> } }
  assert.deepEqual([tr.kind, tr.probe.command, Object.keys(tr.probe.pins)], ['probe', t.command, [t.script]])
  await tick(t, 2)
  assert.equal(t.sent.length, 0)
  writeFileSync(t.data, 'two\n')
  await tick(t, 3)
  assert.equal(t.sent.length, 1)
})

test('tune refuses to make a probe job of a clock job that needs your MCP tools, because a probe wake loads none of them', () => {
  const t = setup()
  const send = 'mcp__claude_ai_Mail__send'
  t.s.add(KEY, { id: 'p1', cron: '* * * * *', prompt: 'mail the change', recurring: true, needs: [send] } as never, T0)
  assert.match(t.s.tune(KEY, 'p1', { command: t.command }, minute(1)) ?? '', new RegExp(`needs ${send}.*teammate's trust`))
  assert.match(t.s.tune(KEY, 'p1', { command: t.command, needs: [send, 'mcp__x__y'] }, minute(1)) ?? '', /teammate's trust/)
  assert.equal(t.store.schedules()[0]!.trigger, undefined)
  assert.deepEqual(t.store.schedules()[0]!.needs, [send])
  assert.equal(t.s.tune(KEY, 'p1', { command: t.command, needs: [] }, minute(1)), undefined)
  assert.equal(t.store.schedules()[0]!.trigger?.kind, 'probe')
})

test('a recovered probe withdraws a queued alert before retrying, even if the new wake is busy', async () => {
  const t = setup({ tripwires: { failPing: 1 } })
  await baseline(t)
  t.state.pingOk = false
  writeFileSync(t.script, 'echo changed\n')
  await tick(t, 2)
  assert.ok(t.store.jobState('p1').pending)
  t.state.pingOk = true
  writeFileSync(t.script, `cat ${t.data}\n`)
  writeFileSync(t.data, 'two\n')
  t.busy.add(`${KEY}#side-job-p1`)
  await tick(t, 3)
  assert.equal(t.pings.length, 0)
  assert.equal(t.store.jobState('p1').pending, undefined)
  assert.equal(t.store.jobState('p1').refused, undefined)
  t.busy.clear()
  await tick(t, 4)
  assert.equal(t.sent.length, 1)
})

test('a failed alert cannot keep a recovered check from running after a restart', async () => {
  const t = setup({ tripwires: { failPing: 2 } })
  t.state.pingOk = false
  assert.equal(add(t, { command: `grep ok ${t.data}`, reads: [t.data] }), undefined)
  await tick(t, 1); await tick(t, 2)
  assert.equal(t.store.jobState('p1').pending?.tries, 1)
  writeFileSync(t.data, 'ok\n')
  const restarted = t.make()
  restarted.tick(minute(3)); await restarted.settled()
  assert.deepEqual(t.dms, [])
  assert.equal(t.store.jobState('p1').pending, undefined)
  assert.equal(t.store.jobState('p1').fails, 0)
})

test('replacing a command retires its failures even when its old alert is still posting', async () => {
  const t = setup({ tripwires: { failPing: 1 } })
  assert.equal(add(t, { command: 'echo old >&2; exit 1' }), undefined)
  const replacement = 'echo new >&2; exit 1'
  t.state.pingOk = false
  t.state.duringPing = () => {
    assert.equal(t.s.tune(KEY, 'p1', { command: replacement }, minute(1)), undefined)
  }
  await tick(t, 1)
  assert.deepEqual(t.store.jobState('p1'), { fails: 0 })
  assert.deepEqual(t.dms, [])
  t.state.duringPing = undefined
  t.state.pingOk = true
  await tick(t, 2)
  assert.equal(t.pings.length, 1)
  assert.match(t.pings[0]!, /Error: new/)
  assert.doesNotMatch(t.pings[0]!, /old/)
})

describe('a watch whose probe keeps failing repairs itself before it tells the owner', () => {
  const broken = async (o: { repairs: boolean; hide?: (s: string) => string; prompt?: string }) => { const t = setup(o); assert.equal(add(t, { command: t.command }, o.prompt ? { prompt: o.prompt } : {}), undefined); await tick(t, 1); rmSync(t.data); return t }
  test('the third failure in a row wakes the job once to find the cause, with the error in the task', async () => {
    const t = await broken({ repairs: true })
    for (let n = 2; n <= 8; n++) await tick(t, n)
    assert.equal(t.sent.length, 1)
    assert.match(t.sent[0]![1].content, /failed 3 times in a row[\s\S]*No such file/)
    assert.match(t.sent[0]![1].content, /say what changed/)
    assert.deepEqual(t.dms, [])
  })
  test('a watch still blind after six hours is told to the owner once, by what it watches', async () => {
    const t = await broken({ repairs: true })
    for (const n of [2, 3, 4, 5, 6, 7, 8, 370, 371, 372]) await tick(t, n)
    assert.equal(t.dms.length, 1)
    assert.match(t.dms[0]!, /say what changed/)
  })
  test('the message about a blind watch hides a private value before the prompt is cut', async () => {
    const value = 'one value to keep hidden'
    const t = await broken({ repairs: true, prompt: `${'word '.repeat(22)}${value}`, hide: s => s.replaceAll(value, '[secret]') })
    for (const n of [2, 3, 4, 370]) await tick(t, n)
    assert.equal(t.dms.length, 1)
    assert.doesNotMatch(t.dms[0]!, /one va/)
    assert.match(t.dms[0]!, /\[secret\]/)
  })
  test('when the message about a blind watch does not reach the owner, the next look sends it again', async () => {
    const t = await broken({ repairs: true })
    t.state.ownerOk = false
    for (const n of [2, 3, 4, 370]) await tick(t, n)
    t.state.ownerOk = true
    for (const n of [371, 372]) await tick(t, n)
    assert.equal(t.dms.length, 1)
  })
  test('a watch outside the owner DM is not repaired this way', async () => {
    const t = await broken({ repairs: false })
    for (const n of [2, 3, 4, 370]) await tick(t, n)
    assert.deepEqual([t.sent.length, t.dms.length], [0, 0])
  })
})
