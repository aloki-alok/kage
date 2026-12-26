import { test } from 'node:test'
import assert from 'node:assert/strict'
import { offSlackLines, tokenLines } from '../doctor.ts'

const base = { status: 'local 2026-12-24T00:00:00.000Z pid 7 as @kage', alive: true, version: '1.0' }

test('no Slack is fine, not a failure', () => {
  const got = offSlackLines({ ...base, setup: { kind: 'none' } })
  assert.deepEqual(got.map(l => l.kind), ['ok', 'ok'])
  assert.match(got[0]!.text, /Slack is not set up: Kage runs in the app/)
})

test('Slack half set up fails and names the gap, running or not', () => {
  for (const alive of [true, false]) {
    const got = offSlackLines({ ...base, alive, setup: { kind: 'partial', reason: 'slack.app is missing in secrets.json' } })
    assert.equal(got[0]!.kind, 'fail')
    assert.match(got[0]!.text, /slack\.app is missing/)
  }
})

test('Slack refused by the running hub fails with its reason', () => {
  const got = offSlackLines({ ...base, status: 'refused 2026-12-24T00:00:00.000Z pid 7 as @kage: Slack refused the tokens (invalid_auth)', setup: { kind: 'ready' } })
  assert.equal(got[0]!.kind, 'fail')
  assert.match(got[0]!.text, /invalid_auth.*kage slack save/)
})

test('a start that waits for Slack names the cause, and says it goes on by itself', () => {
  const [line, ...rest] = offSlackLines({ ...base, status: 'waiting 2026-12-24T00:00:00.000Z pid 7 as @kage', setup: { kind: 'ready' } })
  assert.equal(line?.kind, 'fail')
  assert.deepEqual(rest, [], 'the version on file is from the run before')
  assert.match(line!.text, /waiting for Slack.*internet.*by itself/)
  assert.match(line!.app!.say, /waiting for Slack.*internet.*by itself/)
  assert.deepEqual(offSlackLines({ ...base, alive: false, status: 'waiting x pid 7 as @kage', setup: { kind: 'ready' } }), [])
})

test('with no Slack, a hub that is not running claims nothing: the service check says so', () => {
  assert.deepEqual(offSlackLines({ ...base, alive: false, setup: { kind: 'none' } }), [])
})

test('every Slack failure has words for the app', () => {
  const half = offSlackLines({ ...base, setup: { kind: 'partial', reason: 'slack.app is missing in secrets.json' } })
  const refused = offSlackLines({ ...base, status: 'refused x pid 7 as @kage: no', setup: { kind: 'ready' } })
  for (const line of [half[0], refused[0]]) assert.match(line?.app?.say ?? '', /Connectors/)
})

test('a working Slack is left to the usual lines', () => {
  assert.deepEqual(offSlackLines({ ...base, status: 'connected x pid 7 as @kage', setup: { kind: 'ready' } }), [])
  assert.deepEqual(offSlackLines({ ...base, status: '', alive: false, setup: { kind: 'ready' } }), [])
})

test('a secrets file with no Slack key in it asks for no Slack token', () => {
  const lines = tokenLines({ hasSettings: true, dir: '/d', file: '/d/secrets.json', mode: '600', slack: {}, none: true })
  assert.deepEqual(lines.map(l => [l.kind, l.text]), [['ok', 'token file is private (600)']])
})
