import { test } from 'node:test'
import assert from 'node:assert/strict'
import { afterRun, causeOfError, type RunnerHealth } from '../runner-health.ts'

const at = Date.parse('2026-12-09T08:00:00Z'), MIN = 60_000
const unchecked: RunnerHealth = { state: 'unchecked' }

test('a turn that answered makes the runner ready: readiness comes from runs, not a found claude binary (#838)', () => {
  assert.deepEqual(afterRun(unchecked, { kind: 'answered', at }), { state: 'ready', at })
})

test('a session that could not start makes it failing, with the cause and the fix', () => {
  const h = afterRun({ state: 'ready', at }, { kind: 'start-failed', at: at + MIN, detail: 'spawn claude ENOENT' })
  assert.equal(h.state, 'failing')
  assert.ok(h.state === 'failing')
  assert.equal(h.cause, 'start-failed')
  assert.equal(h.since, at + MIN)
  assert.equal(h.detail, 'spawn claude ENOENT')
  assert.match(h.fix, /kage doctor/)
})

test('a second failure keeps the time the trouble began and shows the newest cause', () => {
  const first = afterRun(unchecked, { kind: 'start-failed', at, detail: 'one' })
  const second = afterRun(first, { kind: 'refused', at: at + 5 * MIN, code: 'authentication_failed' })
  assert.ok(second.state === 'failing')
  assert.equal(second.since, at)
  assert.equal(second.at, at + 5 * MIN)
  assert.equal(second.cause, 'signed-out')
})

test('one answered turn clears the failure', () => {
  const failing = afterRun(unchecked, { kind: 'crashed', at, detail: 'exit 1' })
  assert.deepEqual(afterRun(failing, { kind: 'answered', at: at + MIN }), { state: 'ready', at: at + MIN })
})

test('only account and setup errors count: a rate limit or a long answer is not an execution failure', () => {
  assert.equal(causeOfError('authentication_failed'), 'signed-out')
  assert.equal(causeOfError('oauth_org_not_allowed'), 'signed-out')
  assert.equal(causeOfError('billing_error'), 'account')
  assert.equal(causeOfError('account_on_hold'), 'account')
  assert.equal(causeOfError('model_not_found'), 'model')
  for (const passing of ['rate_limit', 'overloaded', 'max_output_tokens', 'server_error', 'unknown', undefined]) assert.equal(causeOfError(passing), undefined, String(passing))
})

test('a long or multi-line detail is cut to one short line', () => {
  const h = afterRun(unchecked, { kind: 'crashed', at, detail: `line one\nline two ${'x'.repeat(400)}` })
  assert.ok(h.state === 'failing')
  assert.ok(!h.detail?.includes('\n'))
  assert.ok((h.detail?.length ?? 0) <= 200)
})
