import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PORTS } from '../../core/connect.ts'
import { phonePorts } from '../phone.ts'
import { inTurn } from './phone-door-setup.ts'

const none = async () => []

test('a first port is random in 20000 to 29999, with no shared default', async () => {
  const drawn = await phonePorts({}, none)(undefined, false)
  assert.ok(drawn.length > 1 && drawn.every(port => port >= 20_000 && port <= 29_999), String(drawn))
  assert.notDeepEqual(await phonePorts({}, none)(undefined, false), drawn)
  assert.deepEqual(Object.values(PORTS).filter(port => port >= 20_000 && port <= 29_999), [])
})

test('a kept port comes first, and a port a route leads to is never taken', async () => {
  const ports = phonePorts({ pick: inTurn(21_000, 22_000) }, async () => [21_000])
  assert.deepEqual(await ports(23_000, false), [23_000, 22_000])
  assert.deepEqual(await ports(21_000, false), [22_000])
})

test('while a route may be up, only the kept port will do', async () => {
  assert.deepEqual(await phonePorts({ pick: inTurn(21_000) }, async () => [23_000])(23_000, true), [23_000])
})
