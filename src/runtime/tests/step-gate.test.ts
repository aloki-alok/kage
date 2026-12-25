import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hubSteps, stepGate, type StepMode } from '../step-gate.ts'
import { openLedgers } from '../ledger.ts'
import type { TrustLine } from '../../core/trust.ts'
import { stepOf, stepReach } from '../../core/step.ts'

const FILES: Record<string, string> = { '_plans/invoice/create_invoice.py': "env['account.move'].create({'move_type': 'out_invoice'})" }

function setup(o: { mode?: StepMode; jev?: { routine: number; owner: number } | { error: string } | 'none'; lines?: [string, string][] } = {}) {
  const records: string[] = []
  const asked: string[] = []
  const answer = o.jev ?? { routine: 0.97, owner: 0.05 }
  const gate = stepGate({
    mode: () => o.mode ?? 'on',
    covered: (who, _step, reach) => (o.lines ?? []).some(([w, r]) => w === who && r === reach) ? 'T7' : undefined,
    ...answer !== 'none' && { jev: async (masked: string) => { asked.push(masked); return 'error' in answer ? answer : { run: answer.routine >= 0.9 && answer.owner <= 0.3, ...answer } } },
    read: path => FILES[path],
    record: (_key, who, v, mode) => records.push(`${who} ${v.by} ${v.run ? 'run' : 'ask'} ${mode}`),
  })
  return { gate, records, asked }
}
const SAM = 'U0SAM'

test('with trust.steps off, no step is cleared and Jev is never asked', async () => {
  const t = setup({ mode: 'off' })
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'tail -5 /var/log/odoo/odoo.log'", SAM)
  assert.deepEqual(await t.gate.allow('C1:1.1'), { ok: false, why: 'no relay for this session' })
  assert.deepEqual(t.asked, [])
})

test('a relay with no shell step running in that thread is refused', async () => {
  const t = setup()
  assert.equal((await t.gate.allow('C1:1.1')).ok, false)
  assert.deepEqual(t.asked, [])
})

test('a floor step is refused without asking Jev, and the refusal names a kind that never learns', async () => {
  const t = setup()
  t.gate.started('C1:1.1', 'tu1', 'prodsql "DELETE FROM queue_job"', SAM)
  const r = await t.gate.allow('C1:1.1')
  assert.equal(r.ok, false)
  assert.match((r as { why: string }).why, /a database delete.*kind prod-shell/)
  assert.deepEqual(t.asked, [])
  assert.deepEqual(t.records, ['U0SAM floor ask on'])
})

test('a standing yes for this teammate and this exact step runs it with no Jev call; another teammate or a changed step is not covered', async () => {
  const command = 'prod-odoo-shell _plans/invoice/create_invoice.py'
  const reach = stepReach(stepOf(command, p => FILES[p]))
  const t = setup({ lines: [[SAM, reach]], jev: { routine: 0.2, owner: 0.9 } })
  t.gate.started('C1:1.1', 'tu1', command, SAM)
  assert.deepEqual(await t.gate.allow('C1:1.1'), { ok: true })
  assert.deepEqual(t.asked, [])
  t.gate.started('C2:1.1', 'tu2', command, 'U0OTHER')
  assert.equal((await t.gate.allow('C2:1.1')).ok, false)
  t.gate.started('C3:1.1', 'tu3', `${command} --post`, SAM)
  assert.equal((await t.gate.allow('C3:1.1')).ok, false)
})

test('Jev clears a step it is sure is routine, and sees only the masked command', async () => {
  const t = setup()
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'grep alok@example.com /var/log/odoo/odoo.log'", SAM)
  assert.deepEqual(await t.gate.allow('C1:1.1'), { ok: true })
  assert.equal(t.asked.length, 1)
  assert.ok(!t.asked[0]!.includes('alok@example.com'))
})

test('a step Jev is unsure about, or one asked while Jev is down, is refused with the reach a yes always would save', async () => {
  for (const jev of [{ routine: 0.85, owner: 0.1 }, { error: 'timeout' }, 'none'] as const) {
    const t = setup({ jev })
    t.gate.started('C1:1.1', 'tu1', "ssh prod 'tail -5 /var/log/odoo/odoo.log'", SAM)
    const r = await t.gate.allow('C1:1.1')
    assert.equal(r.ok, false)
    assert.match((r as { why: string }).why, /kind step and reach "ssh@[0-9a-f]{12}"/)
  }
})

test('in shadow mode the gate decides and records, but never clears a step', async () => {
  const t = setup({ mode: 'shadow' })
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'tail -5 /var/log/odoo/odoo.log'", SAM)
  const r = await t.gate.allow('C1:1.1')
  assert.equal(r.ok, false)
  assert.match((r as { why: string }).why, /would have run/)
  assert.deepEqual(t.records, ['U0SAM jev run shadow'])
})

test('two shell steps at once, a turn with no single listed teammate, or an ended step: nothing is cleared', async () => {
  const t = setup()
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'uptime'", SAM)
  t.gate.started('C1:1.1', 'tu2', "ssh prod 'df -h'", SAM)
  assert.match((await t.gate.allow('C1:1.1') as { why: string }).why, /several shell steps/)
  t.gate.started('C2:1.1', 'tu3', "ssh prod 'uptime'", undefined)
  assert.equal((await t.gate.allow('C2:1.1')).ok, false)
  t.gate.started('C3:1.1', 'tu4', "ssh prod 'uptime'", SAM)
  t.gate.ended('C3:1.1', 'tu4')
  assert.equal((await t.gate.allow('C3:1.1')).ok, false)
  assert.deepEqual(t.asked, [])
})

test('one step that opens several relays is judged once', async () => {
  const t = setup()
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'uptime' && ssh prod 'df -h'", SAM)
  await t.gate.allow('C1:1.1')
  await t.gate.allow('C1:1.1')
  assert.equal(t.asked.length, 1)
  assert.equal(t.records.length, 1)
})

test('a cleared step holds its relay only while that tool call runs, so a later step in the same turn cannot reuse it', async () => {
  const t = setup()
  assert.equal(t.gate.passOf('C1:1.1'), undefined)
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'uptime'", SAM)
  assert.equal(t.gate.passOf('C1:1.1'), undefined)
  await t.gate.allow('C1:1.1')
  assert.equal(t.gate.passOf('C1:1.1'), 'tu1')
  t.gate.ended('C1:1.1', 'tu1')
  assert.equal(t.gate.passOf('C1:1.1'), undefined)
  const unsure = setup({ jev: { routine: 0.5, owner: 0.5 } })
  unsure.gate.started('C1:1.1', 'tu2', "ssh prod 'uptime'", SAM)
  await unsure.gate.allow('C1:1.1')
  assert.equal(unsure.gate.passOf('C1:1.1'), undefined)
})

test('once a step starts in the background, no later step in that thread is cleared, because its process may still open a relay', async () => {
  for (const [command, background] of [["bash -c 'sleep 5; ssh h uptime' &", false], ['(sleep 60; ssh prod "$(cat /tmp/next)") & echo started', false], ['sleep 100 & echo done', false], ['ssh prod uptime 2>&1 & true', false], ['nohup ./watch.sh > out.log', false], ['setsid ./watch.sh', false], ["ssh prod 'uptime'", true]] as const) {
    const t = setup()
    t.gate.started('C1:1.1', 'tu1', command, SAM, background)
    assert.equal((await t.gate.allow('C1:1.1')).ok, false, command)
    t.gate.ended('C1:1.1', 'tu1')
    t.gate.ended('C1:1.1')
    t.gate.started('C1:1.1', 'tu2', 'sleep 10', SAM)
    const r = await t.gate.allow('C1:1.1')
    assert.equal(r.ok, false, command)
    assert.match((r as { why: string }).why, /background/)
  }
  for (const c of ["ssh prod 'uptime' 2>&1 && curl -s 'https://x.io/?a=1&b=2' &>/dev/null", 'ssh prod uptime; echo "a & b"; grep "R&D" f', 'ssh prod uptime; echo $((1&3)) |& cat', 'ssh prod uptime; echo "$((1&3))"', `curl "api.x.io/?a=1&b=2"; ssh prod uptime`]) {
    const t = setup()
    t.gate.started('C1:1.1', 'tu1', c, SAM)
    assert.deepEqual(await t.gate.allow('C1:1.1'), { ok: true }, c)
  }
})

test("the hub clears a teammate's script in a folder they have a folder yes for, with no Jev, and nothing outside it or for anyone else", async () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-steps-'))
  for (const [dir, body] of [['plans/acme-invoice', 'print(1)'], ['plans/cleanup', 'print(2)']] as const) { mkdirSync(join(home, dir), { recursive: true }); writeFileSync(join(home, dir, 'run.py'), body) }
  const line: TrustLine = { id: 'T9', who: SAM, kind: 'step', reach: '~/plans/*-invoice/*.py', answer: 'yes', once: false, link: 'test', at: new Date().toISOString(), state: 'live' }
  const gate = hubSteps({ mode: () => 'on', lines: () => [line], home, ledgers: openLedgers(home) })
  const run = async (key: string, command: string, who = SAM) => { gate.started(key, 'tu', command, who); return (await gate.allow(key)).ok }
  assert.equal(await run('C1:1.1', 'cd ~/plans/acme-invoice && prod-odoo-shell run.py 2>&1 | tail -3'), true)
  assert.equal(await run('C2:1.1', 'prod-odoo-shell ~/plans/cleanup/run.py'), false)
  assert.equal(await run('C3:1.1', 'prod-odoo-shell ~/plans/acme-invoice/run.py', 'U0OTHER'), false)
})

test('a no on a folder, and a yes that was for one time, never clear a later script there', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-steps-'))
  mkdirSync(join(home, 'jobs')); writeFileSync(join(home, 'jobs', 'run.py'), 'print(1)')
  const line = (id: string, more: Partial<TrustLine>): TrustLine => ({ id, who: SAM, kind: 'step', reach: '~/jobs/*.py', answer: 'yes', once: false, link: 'test', at: new Date().toISOString(), state: 'live', ...more })
  const run = async (lines: TrustLine[]) => {
    const gate = hubSteps({ mode: () => 'on', lines: () => lines, home, ledgers: openLedgers(home) })
    gate.started('C1:1.1', 'tu', 'prod-odoo-shell ~/jobs/run.py', SAM)
    return (await gate.allow('C1:1.1')).ok
  }
  assert.equal(await run([line('T1', {})]), true)
  assert.equal(await run([line('T1', { answer: 'no' })]), false)
  assert.equal(await run([line('T1', { once: true })]), false)
  assert.equal(await run([line('T1', {}), line('T2', { answer: 'no', reach: '~/jobs/r*.py' })]), false)
})

test("the owner's no holds when Jev would run the step: for the exact step, for its folder, and for a step a wider yes also covers", async () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-steps-'))
  mkdirSync(join(home, 'jobs')); writeFileSync(join(home, 'jobs', 'run.py'), 'print(1)')
  const command = 'prod-odoo-shell ~/jobs/run.py'
  const line = (id: string, more: Partial<TrustLine>): TrustLine => ({ id, who: SAM, kind: 'step', reach: '~/jobs/*.py', answer: 'yes', once: false, link: 'test', at: new Date().toISOString(), state: 'live', ...more })
  let asked = 0
  const run = async (lines: TrustLine[]) => {
    const gate = hubSteps({ mode: () => 'on', lines: () => lines, home, ledgers: openLedgers(home), jev: async () => { asked++; return { run: true, routine: 1, owner: 0 } } })
    gate.started('C1:1.1', 'tu', command, SAM)
    return gate.allow('C1:1.1')
  }
  const exact = /reach "([^"]+)"/.exec((await hubNo(home, command)).why)![1]!
  assert.equal((await run([])).ok, true)
  assert.equal(asked, 1)
  for (const lines of [[line('T1', { answer: 'no' })], [line('T1', { answer: 'no', reach: exact })], [line('T1', { answer: 'no', reach: exact }), line('T2', {})]]) {
    const r = await run(lines)
    assert.match((r as { why: string }).why, /the owner said no/)
  }
  assert.equal(asked, 1)
})
async function hubNo(home: string, command: string) {
  const gate = hubSteps({ mode: () => 'on', lines: () => [], home, ledgers: openLedgers(home) })
  gate.started('C9:1.1', 'tu', command, SAM)
  return await gate.allow('C9:1.1') as { ok: false; why: string }
}
