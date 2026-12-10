import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claudeSignedOut, readHealth, type Runner } from '../health.ts'

test('a running hub gives the connectors it reports, and a row of the wrong shape is dropped', () => {
  const body = { type: 'health', lines: ['email on'], rows: [{ name: 'email', on: true }, { name: 'slack', on: false, extra: 1 }, { name: 7 }, null] }
  assert.deepEqual(readHealth(200, body), { kind: 'ready', connectors: [{ name: 'email', on: true }, { name: 'slack', on: false }], runner: { state: 'unknown' } })
})

test('each failure the bridge names becomes its own state, so the page says the one fix', () => {
  assert.deepEqual(readHealth(401, null), { kind: 'signed-out' })
  assert.deepEqual(readHealth(503, null), { kind: 'hub-down' })
  assert.deepEqual(readHealth(502, null), { kind: 'failed', status: 502 })
  assert.deepEqual(readHealth(200, { type: 'health' }), { kind: 'failed', status: 200 })
  assert.deepEqual(readHealth(200, null), { kind: 'failed', status: 200 })
})

test('the runner comes from real runs: unchecked, ready or failing with its fix, and an older hub that sends none is unknown, never "connected" (#838)', () => {
  const runnerOf = (runner: unknown) => { const h = readHealth(200, { rows: [], runner }); return h.kind === 'ready' ? h.runner : undefined }
  assert.deepEqual(runnerOf({ via: 'sdk', state: 'unchecked' }), { state: 'unchecked', via: 'sdk' })
  assert.deepEqual(runnerOf({ via: 'sdk', state: 'ready', at: 5 }), { state: 'ready', via: 'sdk', at: 5 })
  assert.deepEqual(runnerOf({ via: 'sdk', state: 'failing', since: 1, at: 2, cause: 'signed-out', fix: 'Sign in.', detail: 'authentication_failed' }),
    { state: 'failing', via: 'sdk', since: 1, at: 2, cause: 'signed-out', fix: 'Sign in.', detail: 'authentication_failed' })
  assert.deepEqual(runnerOf(undefined), { state: 'unknown' })
  assert.deepEqual(runnerOf({ via: 'sdk', state: 'failing', at: 2 }), { state: 'unknown' })
  assert.deepEqual(runnerOf({ via: 'cloud', state: 'ready', at: 2 }), { state: 'unknown' })
})

test('a runner that fails because Claude Code is signed out is told apart from other failures', () => {
  const failing = (cause: string, fix: string): Runner => ({ state: 'failing', via: 'sdk', since: 1, at: 2, cause, fix })
  assert.equal(claudeSignedOut(failing('not logged in', 'Run claude and sign in.')), true)
  assert.equal(claudeSignedOut(failing('exit 1', 'Run claude login again.')), true)
  assert.equal(claudeSignedOut(failing('rate limited', 'Wait a minute.')), false)
  assert.equal(claudeSignedOut({ state: 'ready', via: 'sdk', at: 1 }), false)
})
