import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { doctorWatch, failureSeen, failureWatch, runDoctor } from '../doctor-watch.ts'

function setup(outs: string[], sent = true, o: { fileOk?: () => boolean; canFile?: boolean; clock?: { t: number } } = {}) {
  const saved = new Map<string, unknown>(), dms: string[] = [], events: string[] = [], filed: string[] = []
  const clock = o.clock ?? { t: 0 }
  const check = doctorWatch({
    file: async r => { if (o.fileOk && !o.fileOk()) throw new Error('gh down'); filed.push(r.title) },
    canFile: async () => o.canFile ?? true,
    now: () => clock.t,
    run: async () => outs.shift() ?? '',
    store: { load: k => saved.get(k), save: (k, v) => { saved.set(k, v) } },
    say: async t => { dms.push(t); return sent },
    event: d => { events.push(d) },
  })
  return { check, saved, dms, events, filed }
}

test('the hourly doctor DMs a failure seen twice once, stays quiet while it lasts, and says when it clears, one event per run (#153)', async () => {
  const fail = 'FAIL  token file: run chmod 600 x'
  const t = setup([fail, fail, fail, 'ok    all fine'])
  await t.check(); await t.check(); await t.check(); await t.check()
  assert.equal(t.dms.length, 2)
  assert.match(t.dms[0]!, /token file: run chmod 600 x/)
  assert.match(t.dms[1]!, /all good again/)
  assert.deepEqual(t.events, ['doctor failing=1 told=0', 'doctor failing=1 told=1', 'doctor failing=1 told=1', 'doctor failing=0 told=0'])
})

test('a DM that did not go out is tried again on the next run', async () => {
  const t = setup(['FAIL  a', 'FAIL  a', 'FAIL  a'], false)
  await t.check(); await t.check(); await t.check()
  assert.equal(t.dms.length, 2)
  assert.deepEqual(t.saved.get('doctor-told'), [])
})

test('a doctor that runs past its time limit is a failure, not an all good', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-dr-'))
  writeFileSync(join(dir, 'setup.sh'), '#!/bin/sh\necho "ok    tools"\nexec sleep 5\n')
  chmodSync(join(dir, 'setup.sh'), 0o755)
  const out = await runDoctor(dir, 300)()
  assert.match(out, /^ok    tools$/m)
  assert.match(out, /^FAIL  the doctor took over 0\.3 s, so some checks did not finish$/m)
})

test('a check that keeps failing to run is filed once as a bug, and a known fix line never is (#153)', async () => {
  const out = 'FAIL  slack: the check did not run (boom)\nFAIL  token file: run chmod 600 x'
  const t = setup([out, out, out])
  await t.check(); await t.check(); await t.check()
  assert.deepEqual(t.filed, ['kage doctor: the slack check did not run'])
})

const threw = 'FAIL  slack: the check did not run (boom)'

test('a filing that failed is tried again on the next run', async () => {
  let ok = false
  const t = setup([threw, threw, threw], true, { fileOk: () => ok })
  await t.check(); await t.check()
  assert.deepEqual(t.filed, [])
  assert.ok(t.events.includes('doctor file failed'))
  ok = true
  await t.check()
  assert.deepEqual(t.filed, ['kage doctor: the slack check did not run'])
})

test('a check that flips files at most once a day', async () => {
  const clock = { t: 0 }, ok = 'ok    fine'
  const t = setup([threw, threw, ok, threw, threw, threw, threw], true, { clock })
  for (let i = 0; i < 5; i++) await t.check()
  assert.equal(t.filed.length, 1)
  clock.t = 86_400_000
  await t.check()
  assert.equal(t.filed.length, 2)
})

test('a hub that cannot push to the Kage repo files nothing', async () => {
  const t = setup([threw, threw], true, { canFile: false })
  await t.check(); await t.check()
  assert.deepEqual(t.filed, [])
})

test('each fix the doctor applied is one event (#153)', async () => {
  const t = setup(['fixed token file: run chmod 600 /k/s\nok    tools', 'ok    tools'])
  await t.check(); await t.check()
  assert.deepEqual(t.events, ['doctor fixed: token file: run chmod 600 /k/s', 'doctor failing=0 told=0', 'doctor failing=0 told=0'])
})

test('failureWatch DMs a failure that repeated past report.failureRepeats once, and tries again when the DM did not go out', async () => {
  const saved = new Map<string, unknown>(), dms: string[] = []
  let sent = false
  const today = Array.from({ length: 3 }, () => ({ kind: 'error', detail: 'meetbot_unreachable' }))
  const watch = failureWatch({
    events: () => today, day: () => '2026-11-24', atLeast: () => 3,
    store: { load: k => saved.get(k), save: (k, v) => { saved.set(k, v) } },
    say: async t => { dms.push(t); return sent },
  })
  await watch()
  sent = true
  await watch(); await watch()
  assert.equal(dms.length, 2)
  assert.match(dms[1]!, /meetbot_unreachable: 3 times/)
})

test('the failure DM names the failing job, its times and its last error line, from the log lines that counted it (#775)', async () => {
  const seen = failureSeen(), dms: string[] = [], day = new Date(2026, 10, 24, 12, 25).toISOString().slice(0, 10)
  for (const [h, m] of [[9, 10], [10, 15], [11, 20], [12, 25]] as const) seen.see(['tripwire probe failed', 'job-a1', 'exit 1', 'psql: CalledProcessError'], new Date(2026, 10, 24, h, m).getTime())
  seen.see(['session ended'], new Date(2026, 10, 24, 12, 30).getTime())
  seen.see(['a plain line', 'job-a1'], new Date(2026, 10, 24, 12, 31).getTime())
  const watch = failureWatch({
    events: () => Array.from({ length: 4 }, () => ({ kind: 'error', detail: 'probe_failed' })), day: () => day, atLeast: () => 3,
    seen: () => seen.on(day),
    store: { load: () => undefined, save: () => {} },
    say: async t => { dms.push(t); return true },
  })
  await watch()
  assert.match(dms[0]!, /• probe_failed: 4 times, last at 10:15, 11:20, 12:25\. Last error: job-a1 exit 1 psql: CalledProcessError/)
  assert.deepEqual(Object.keys(seen.on(day)).sort(), ['probe_failed', 'session_ended'])
  assert.deepEqual(seen.on('2026-11-30'), {})
})

test('failure lines in the same minute record one time, and a multi-line error becomes one line (#775)', () => {
  const seen = failureSeen(), t = new Date(2026, 10, 24, 9, 10).getTime(), day = new Date(t).toISOString().slice(0, 10)
  for (let i = 0; i < 5; i++) seen.see(['job x failed', new Error('boom\n  at line two')], t + i * 1000)
  assert.deepEqual(seen.on(day).hub_job, { at: ['09:10'], last: 'boom at line two' })
})

test('a different transient failure delays recovery until a clean check', async () => {
  const { check, dms } = setup(['FAIL  first', 'FAIL  first', 'FAIL  temporary', 'ok    healthy', 'ok    healthy'])
  for (let i = 0; i < 3; i++) await check()
  assert.equal(dms.length, 1)
  await check()
  await check()
  assert.equal(dms.length, 2)
  assert.match(dms[1]!, /all good again/)
})
