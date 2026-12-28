import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lapsedYes } from '../clocks.ts'

const VALUE = 'one value to keep hidden'
const hide = (s: string) => s.replaceAll(VALUE, '[secret]')

test('the notice about an expired yes hides a private value before it is cut, and in the place', () => {
  const told: string[] = []
  const call = { key: 'dm', tool: 'Bash', input: { command: `echo ${'far '.repeat(70)}${VALUE}` }, task: {} }
  lapsedYes({ deferred: { lapsed: () => [call] }, owner: { say: (t: string) => void told.push(t) }, whereOf: () => `#${VALUE}`, hide } as never).run(0)
  assert.equal(told.length, 1)
  assert.doesNotMatch(told[0]!, /one va/)
  assert.match(told[0]!, /in #\[secret\], .*\[secret\]/s)
})
