import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askerName } from '../details.ts'

const known: Record<string, string> = { U0TEST2: 'Alex Kim', U0TEST3: '  ' }
const names = (id: string) => known[id]

test('an asker id shows the name the hub gave for it', () => {
  assert.equal(askerName('U0TEST2', names), 'Alex Kim')
})

test('an asker id with no name, or a blank name, shows nothing, never the id', () => {
  assert.equal(askerName('U0TEST9', names), undefined)
  assert.equal(askerName('U0TEST3', names), undefined)
  assert.equal(askerName('W0TEST1', () => undefined), undefined)
})

test('an asker the hub already sent as a name shows as it is', () => {
  assert.equal(askerName('Alex Kim', names), 'Alex Kim')
  assert.equal(askerName(undefined, names), undefined)
  assert.equal(askerName('', names), undefined)
})
