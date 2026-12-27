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

const fed = (command: string) => `${command} <<'EOF'\nhello\nEOF`

function setup(o: { mode?: StepMode; lines?: [string, string][] } = {}) {
  const records: string[] = []
  const gate = stepGate({
    mode: () => o.mode ?? 'on',
    covered: (who, _step, reach) => (o.lines ?? []).some(([w, r]) => w === who && r === reach) ? 'T7' : undefined,
    read: path => FILES[path],
    record: (_key, who, v, mode) => records.push(`${who} ${v.by} ${v.run ? 'run' : 'ask'} ${mode}`),
  })
  return { gate, records }
}
const SAM = 'U0SAM'
const FEEDS = "ssh prod 'cat > app.conf' <<'EOF'\nmode = off\nEOF"

test('with trust.steps off, no step is cleared', async () => {
  const t = setup({ mode: 'off' })
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'tail -5 /var/log/odoo/odoo.log'", SAM)
  assert.deepEqual(await t.gate.allow('C1:1.1'), { ok: false, why: 'no relay for this session' })
})

test('a relay with no shell step running in that thread is refused', async () => {
  const t = setup()
  assert.equal((await t.gate.allow('C1:1.1')).ok, false)
})

test('a floor step is refused, and the refusal names a kind that never learns', async () => {
  const t = setup()
  t.gate.started('C1:1.1', 'tu1', 'prodsql "DELETE FROM queue_job"', SAM)
  const r = await t.gate.allow('C1:1.1')
  assert.equal(r.ok, false)
  assert.match((r as { why: string }).why, /a database delete.*kind prod-shell/)
  assert.deepEqual(t.records, ['U0SAM floor ask on'])
})

test("a teammate's usual work runs with no ask: a read, a script that adds a record, a test mail, a change to one record", async () => {
  const bodies = { 'inv.py': "env['account.move'].create({'move_type': 'out_invoice'})", 'mail.py': "env['mail.template'].browse(7).send_mail(3)", 'one.py': "env['res.partner'].browse(7).write({'lang': 'en_US'})" }
  Object.assign(FILES, bodies)
  for (const c of ["ssh prod 'tail -5 /var/log/odoo/odoo.log'", 'prodsql "select 1"', ...Object.keys(bodies).map(f => `prod-odoo-shell ${f} 2>&1 | tail -5`)]) {
    const t = setup()
    t.gate.started('C1:1.1', 'tu1', c, SAM)
    assert.deepEqual(await t.gate.allow('C1:1.1'), { ok: true }, c)
    assert.deepEqual(t.records, ['U0SAM usual work run on'])
  }
})

test('a step that destroys something or loads production asks the owner', async () => {
  for (const c of ['prodsql "drop table x"', 'prodsql "alter table sale_order add column x int"', "ssh prod 'rm -rf /srv/x'", "ssh prod 'systemctl restart odoo'", 'prod-odoo-shell missing.py']) {
    const t = setup()
    t.gate.started('C1:1.1', 'tu1', c, SAM)
    assert.match((await t.gate.allow('C1:1.1') as { why: string }).why, /only the owner approves/, c)
  }
})

test('text a step feeds to a command Kage does not read asks, until the owner says yes always to that teammate and exact step', async () => {
  const t = setup({ lines: [[SAM, stepReach(stepOf(FEEDS, () => undefined))]] })
  t.gate.started('C1:1.1', 'tu1', FEEDS, SAM)
  assert.deepEqual(await t.gate.allow('C1:1.1'), { ok: true })
  t.gate.started('C2:1.1', 'tu2', FEEDS, 'U0OTHER')
  assert.match((await t.gate.allow('C2:1.1') as { why: string }).why, /text Kage does not read.*kind step and reach "[^"]+@[0-9a-f]{12}"/)
  t.gate.started('C3:1.1', 'tu3', FEEDS.replace('off', 'on'), SAM)
  assert.equal((await t.gate.allow('C3:1.1')).ok, false)
})

test('in shadow mode the gate decides and records, but never clears a step', async () => {
  const t = setup({ mode: 'shadow' })
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'tail -5 /var/log/odoo/odoo.log'", SAM)
  const r = await t.gate.allow('C1:1.1')
  assert.equal(r.ok, false)
  assert.match((r as { why: string }).why, /would have run/)
  assert.deepEqual(t.records, ['U0SAM usual work run shadow'])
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
})

test('one step that opens several relays is judged once', async () => {
  const t = setup()
  t.gate.started('C1:1.1', 'tu1', "ssh prod 'uptime' && ssh prod 'df -h'", SAM)
  await t.gate.allow('C1:1.1')
  await t.gate.allow('C1:1.1')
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
  t.gate.started('C1:1.1', 'tu2', FEEDS, SAM)
  await t.gate.allow('C1:1.1')
  assert.equal(t.gate.passOf('C1:1.1'), undefined)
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

test("the hub clears a script fed unread text in a folder the teammate has a folder yes for, and nothing outside it or for anyone else", async () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-steps-'))
  for (const [dir, body] of [['plans/acme-invoice', 'print(1)'], ['plans/cleanup', 'print(2)']] as const) { mkdirSync(join(home, dir), { recursive: true }); writeFileSync(join(home, dir, 'run.py'), body) }
  const line: TrustLine = { id: 'T9', who: SAM, kind: 'step', reach: '~/plans/*-invoice/*.py', answer: 'yes', once: false, link: 'test', at: new Date().toISOString(), state: 'live' }
  const gate = hubSteps({ mode: () => 'on', lines: () => [line], home, ledgers: openLedgers(home) })
  const run = async (key: string, command: string, who = SAM) => { gate.started(key, 'tu', fed(command), who); return (await gate.allow(key)).ok }
  assert.equal(await run('C1:1.1', 'cd ~/plans/acme-invoice && prod-odoo-shell run.py'), true)
  assert.equal(await run('C2:1.1', 'prod-odoo-shell ~/plans/cleanup/run.py'), false)
  assert.equal(await run('C3:1.1', 'prod-odoo-shell ~/plans/acme-invoice/run.py', 'U0OTHER'), false)
})

test('a no on a folder, and a yes that was for one time, never clear a later script there', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-steps-'))
  mkdirSync(join(home, 'jobs')); writeFileSync(join(home, 'jobs', 'run.py'), 'print(1)')
  const line = (id: string, more: Partial<TrustLine>): TrustLine => ({ id, who: SAM, kind: 'step', reach: '~/jobs/*.py', answer: 'yes', once: false, link: 'test', at: new Date().toISOString(), state: 'live', ...more })
  const run = async (lines: TrustLine[]) => {
    const gate = hubSteps({ mode: () => 'on', lines: () => lines, home, ledgers: openLedgers(home) })
    gate.started('C1:1.1', 'tu', fed('prod-odoo-shell ~/jobs/run.py'), SAM)
    return (await gate.allow('C1:1.1')).ok
  }
  assert.equal(await run([line('T1', {})]), true)
  assert.equal(await run([line('T1', { answer: 'no' })]), false)
  assert.equal(await run([line('T1', { once: true })]), false)
  assert.equal(await run([line('T1', {}), line('T2', { answer: 'no', reach: '~/jobs/r*.py' })]), false)
})

test("the owner's no holds for usual work: for the exact step, for its folder, and for a step a wider yes also covers", async () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-steps-'))
  mkdirSync(join(home, 'jobs')); writeFileSync(join(home, 'jobs', 'run.py'), 'print(1)')
  const command = 'prod-odoo-shell ~/jobs/run.py'
  const line = (id: string, more: Partial<TrustLine>): TrustLine => ({ id, who: SAM, kind: 'step', reach: '~/jobs/*.py', answer: 'yes', once: false, link: 'test', at: new Date().toISOString(), state: 'live', ...more })
  const run = async (lines: TrustLine[], step = command) => {
    const gate = hubSteps({ mode: () => 'on', lines: () => lines, home, ledgers: openLedgers(home) })
    gate.started('C1:1.1', 'tu', step, SAM)
    return gate.allow('C1:1.1')
  }
  const exact = stepReach(stepOf(command, () => 'print(1)'))
  assert.equal((await run([])).ok, true)
  for (const lines of [[line('T1', { answer: 'no' })], [line('T1', { answer: 'no', reach: exact })], [line('T1', { answer: 'no', reach: exact }), line('T2', {})]]) {
    const r = await run(lines)
    assert.match((r as { why: string }).why, /the owner said no/)
  }
  for (const around of ['prod-odoo-shell ~/jobs/run.py | sed -n 1,5p', 'ssh prod uptime; prod-odoo-shell ~/jobs/run.py', 'cd ~/jobs && git pull && prod-odoo-shell run.py']) assert.match((await run([line('T1', { answer: 'no' })], around) as { why: string }).why, /the owner said no/, around)
})

test('usual work stays out of the daily receipt, and a step that ran on a standing yes is in it', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-steps-')), ledgers = openLedgers(home), command = fed('cat > app.conf')
  const line: TrustLine = { id: 'T3', who: SAM, kind: 'step', reach: stepReach(stepOf(command, () => undefined)), answer: 'yes', once: false, link: 'test', at: new Date().toISOString(), state: 'live' }
  const gate = hubSteps({ mode: () => 'on', lines: () => [line], home, ledgers })
  gate.started('C1:1.1', 'tu', 'prodsql "select 1"', SAM)
  assert.equal((await gate.allow('C1:1.1')).ok, true)
  gate.started('C2:1.1', 'tu', command, SAM)
  assert.equal((await gate.allow('C2:1.1')).ok, true)
  assert.deepEqual(ledgers.text('trust-steps').trim().split('\n').map(l => l.split('\t').at(-1)), ['T3'])
})
