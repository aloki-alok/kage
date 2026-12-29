import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Task } from '../../core/task.ts'
import { pin } from '../probes.ts'
import { scheduler } from '../scheduler.ts'
import { openStore } from '../store.ts'

const T0 = new Date('2026-11-03T10:00:30').getTime()
const minute = (n: number) => T0 + n * 60_000 + 5_000
const DM = 'D1:'

async function setup(o: { mine?: boolean; first?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-review-')), store = openStore(':memory:')
  store.seen(DM, { connector: 'slack', chat: 'D1', thread: '', kind: 'dm' }, 'your DM', 0)
  const sent: Task[] = [], told: string[] = [], asks: { why: string | undefined }[] = [], paused: string[] = [], state = { ready: 'ready' as 'ready' | 'busy' | 'blocked', open: false, saves: true }, closed: string[] = [], file = join(dir, 'watch.sh')
  const s = scheduler({
    hide: x => x, store, failed: () => {}, deliver: (_k, task) => { sent.push(task); return 'sent' }, ready: () => state.ready, trusted: () => true,
    job: { end: () => {}, freshEvery: () => 0, carryCount: () => 0, carryChars: () => 0, laneDefault: () => true, posted: () => '', project: dir },
    tripwires: () => ({ timeoutSec: 30, patternMax: 200 }), ping: async () => true, owner: async text => { told.push(text); return true }, repairs: () => o.mine !== false,
    pause: id => { paused.push(id); return store.removeSchedule(id) !== undefined }, waiting: (_s, _what, why) => { asks.push({ why }); state.open = state.saves }, unasked: j => { closed.push(j.id); state.open = false }, askOpen: () => state.open,
  })
  const edit = (text: string) => writeFileSync(file, `${text}\n`)
  const run = async (from: number, to: number) => { for (let n = from; n <= to; n++) { s.tick(minute(n)); await s.settled() } }
  edit(o.first ?? 'echo steady')
  assert.equal(s.add(DM, { id: 'p1', cron: '* * * * *', prompt: 'Tell me when the count moves', recurring: true, byOwner: true, probe: { command: `sh ${file}` } }, T0), undefined)
  await run(1, 1)
  const reviews = () => sent.filter(t => t.content.includes('approve_script'))
  return { at: state, store, s, sent, told, asks, paused, closed, edit, run, reviews, file, state: () => store.jobState('p1') }
}

test('an edited script goes to Kage to read, not to the owner, and Kage may let it run again', async () => {
  const t = await setup()
  t.edit('echo steadier')
  await t.run(2, 70)
  assert.deepEqual([t.reviews().length, t.asks, t.paused, t.told], [1, [], [], []])
  assert.match(t.reviews()[0]!.content, /> echo steadier/)
  assert.equal(t.s.approveScript('p1', { by: 'kage', what: 'It prints another word.' }), undefined)
  assert.match(t.told[0]!, /Tell me when the count moves.*It prints another word/s)
  await t.run(72, 200)
  assert.deepEqual([t.state().refused, t.state().dead, t.state().review, t.reviews().length, t.asks], [undefined, undefined, undefined, 1, []])
})

test('a script that changes again after Kage read it is not approved', async () => {
  const t = await setup()
  t.edit('echo steadier')
  await t.run(2, 70)
  t.edit('echo swapped')
  assert.match(t.s.approveScript('p1', { by: 'kage', what: 'same' })!, /changed again/)
  await t.run(72, 73)
  assert.ok(t.state().refused)
})

test('a script that deletes is never approved by Kage, only by the owner, and the job stays on the list', async () => {
  const t = await setup()
  t.edit('psql -c "delete from orders"')
  await t.run(2, 70)
  assert.match(t.s.approveScript('p1', { by: 'kage', what: 'Only reads.' })!, /owner/)
  await t.run(72, 200)
  assert.deepEqual([t.asks.length, t.told.length, t.paused, t.store.schedules().length], [1, 1, [], 1])
  assert.match(t.asks[0]!.why!, /holds a database/)
  assert.equal(t.s.approveScript('p1', { by: 'owner', what: '' }), undefined)
  assert.deepEqual(t.closed, ['p1'])
  assert.equal(t.state().refused, undefined)
})

test('when Kage finds a one-way step, or gives no answer in an hour, the owner is asked once', async () => {
  const t = await setup()
  t.edit('echo mail everyone')
  await t.run(2, 70)
  assert.equal(t.s.askAboutScript('p1', 'It now emails every customer.'), undefined)
  assert.match(t.s.approveScript('p1', { by: 'kage', what: 'Fine after all.' })!, /owner/)
  await t.run(71, 300)
  assert.deepEqual(t.asks, [{ why: 'It now emails every customer.' }])
  const quiet = await setup()
  quiet.edit('echo steadier')
  await quiet.run(2, 300)
  assert.equal(quiet.asks.length, 1)
  assert.match(quiet.asks[0]!.why!, /could not tell/)
})

test('a script nobody edited cannot be approved, and a missing one goes the old way', async () => {
  const t = await setup()
  assert.match(t.s.approveScript('p1', { by: 'owner', what: '' })!, /no edited script/)
  rmSync(t.file)
  await t.run(2, 70)
  assert.deepEqual([t.reviews().length, t.paused], [0, ['p1']])
})

test('a job outside the owner DM is not reviewed by Kage', async () => {
  const t = await setup({ mine: false })
  t.edit('echo steadier')
  await t.run(2, 70)
  assert.deepEqual([t.reviews().length, t.paused], [0, ['p1']])
})

test('a blocked session, or a script edited again and again, still reaches the owner in three hours', async () => {
  const t = await setup()
  t.edit('echo steadier')
  t.at.ready = 'blocked'
  await t.run(2, 300)
  assert.deepEqual([t.reviews().length, t.asks.length, t.told.length, t.paused], [0, 1, 1, []])
  const busy = await setup()
  for (let n = 2; n <= 300; n++) { busy.edit(`echo edit ${Math.min(n, 280)}`); await busy.run(n, n) }
  assert.ok(busy.reviews().length <= 3)
  assert.ok(busy.asks.length >= 1 && busy.asks.length <= 2)
})

test('a question that closed with no answer, or was never saved, comes back', async () => {
  const t = await setup()
  t.edit('echo steadier')
  await t.run(2, 300)
  t.at.open = false
  await t.run(301, 400)
  assert.equal(t.asks.length, 1)
  await t.run(401, 1800)
  assert.deepEqual([t.asks.length, t.told.length], [2, 1])
  const lost = await setup()
  lost.edit('echo steadier')
  lost.at.saves = false
  await lost.run(2, 300)
  lost.at.saves = true
  await lost.run(301, 302)
  assert.equal(lost.at.open, true)
})

test('a script put back closes its question and runs', async () => {
  const t = await setup()
  t.edit('echo steadier')
  await t.run(2, 300)
  t.edit('echo steady')
  await t.run(301, 303)
  assert.deepEqual([t.closed, t.state().refused, t.state().review], [['p1'], undefined, undefined])
})

test('the owner cannot approve what nobody asked them, and a helper that sends is held', async () => {
  const t = await setup()
  writeFileSync(`${t.file}.send.sh`, 'git push\n')
  t.edit(`. ${t.file}.send.sh`)
  await t.run(2, 70)
  assert.match(t.s.approveScript('p1', { by: 'owner', what: '' })!, /not asked/)
  assert.match(t.s.approveScript('p1', { by: 'kage', what: 'Reads.' })!, /git repo/)
  writeFileSync(t.file, `#${'x'.repeat(30_000)}`)
  await t.run(71, 140)
  assert.equal(t.asks.length, 1)
})

test('a script too long to read is asked about, never cleared, and a busy session is tried again at once', async () => {
  const t = await setup()
  t.edit(`#${'x'.repeat(30_000)}`)
  await t.run(2, 70)
  assert.deepEqual([t.reviews().length, t.asks.length], [0, 1])
  const long = await setup()
  long.edit(`. ${long.file}.big.sh`)
  writeFileSync(`${long.file}.big.sh`, `#${'x'.repeat(30_000)}`)
  await long.run(2, 70)
  assert.match(long.s.approveScript('p1', { by: 'kage', what: 'Reads.' })!, /cannot read/)
  const held = await setup()
  held.edit('echo steadier')
  held.at.ready = 'blocked'
  await held.run(2, 80)
  held.at.ready = 'ready'
  await held.run(81, 82)
  assert.equal(held.reviews().length, 1)
})

test('Kage never approves an edited script it cannot read, even when a reading of it is on record', async () => {
  const t = await setup()
  t.edit('echo \0hidden')
  await t.run(2, 2)
  const p = t.store.schedules()[0]!.trigger
  assert.equal(p?.kind, 'probe')
  const pins = p?.kind === 'probe' ? pin(p.probe.command, {}) : {}
  const print = createHash('sha256').update(JSON.stringify(Object.entries(pins).sort())).digest('hex')
  t.store.setJobState('p1', { ...t.state(), review: { print, at: T0 } })
  assert.match(t.s.approveScript('p1', { by: 'kage', what: 'Only reads.' })!, /cannot read/)
  assert.ok(t.state().refused)
})
