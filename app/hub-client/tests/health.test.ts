import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readHealth } from '../health.ts'

test('a running hub gives the connectors it reports, and a row of the wrong shape is dropped', () => {
  const body = { type: 'health', lines: ['email on'], rows: [{ name: 'email', on: true }, { name: 'slack', on: false, extra: 1 }, { name: 7 }, null] }
  assert.deepEqual(readHealth(200, body), { kind: 'ready', connectors: [{ name: 'email', on: true }, { name: 'slack', on: false }] })
})

test('each failure the bridge names becomes its own state, so the page says the one fix', () => {
  assert.deepEqual(readHealth(401, null), { kind: 'signed-out' })
  assert.deepEqual(readHealth(503, null), { kind: 'hub-down' })
  assert.deepEqual(readHealth(502, null), { kind: 'failed', status: 502 })
  assert.deepEqual(readHealth(200, { type: 'health' }), { kind: 'failed', status: 200 })
  assert.deepEqual(readHealth(200, null), { kind: 'failed', status: 200 })
})
