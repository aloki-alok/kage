import { test } from 'node:test'
import assert from 'node:assert/strict'
import { namesTerminal } from '../terminal-words.ts'
import { afterRun, causeOfError, runnerLine, runnerRecord, type RunnerHealth } from '../runner-health.ts'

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

test('a refused saved token names the token, because signing in again does not replace it', () => {
  assert.equal(causeOfError('authentication_failed', true), 'token-refused')
  assert.equal(causeOfError('billing_error', true), 'account')
  const seen = runnerRecord('sdk', () => true)
  seen.see({ kind: 'refused', at, code: 'authentication_failed' })
  const now = seen.now()
  assert.ok(now.state === 'failing')
  assert.match(now.fix, /claude setup-token, then kage login/)
  assert.doesNotMatch(now.fix, /\/login/)
})

test('the doctor fails while Claude refuses the last task, and says nothing about one that crashed or worked', () => {
  const refused = (code: string) => runnerLine(afterRun(unchecked, { kind: 'refused', at, code }))
  for (const code of ['authentication_failed', 'billing_error', 'model_not_found']) assert.equal(refused(code)?.kind, 'fail', code)
  for (const h of [false, true].flatMap(own => ['authentication_failed', 'billing_error', 'model_not_found'].map(code => afterRun(unchecked, { kind: 'refused', at, code }, own)))) assert.equal(namesTerminal(runnerLine(h)!.app!.say), false, runnerLine(h)!.app!.say)
  assert.deepEqual(refused('authentication_failed')!.app!.fix, { run: 'claude-sign-in' })
  assert.match(refused('authentication_failed')!.text, /signed out.*clears after the next task that works/)
  for (const h of [unchecked, { state: 'ready', at } as const, afterRun(unchecked, { kind: 'crashed', at, detail: 'exit 1' })]) assert.equal(runnerLine(h), undefined)
})
