import { test } from 'node:test'
import assert from 'node:assert/strict'
import { focusAfter, nextOpen, tooSoon } from '../decision-open.ts'

const question = (id: string) => ({ id }), approval = (id: string) => ({ id, buttons: true })

test('the first permission card opens by default, even behind an older question', () => {
  assert.equal(nextOpen(undefined, [question('q1'), approval('c1'), approval('c2')], false).id, 'c1')
  assert.equal(nextOpen(undefined, [question('q1'), question('q2')], false).id, 'q1')
})

test('a permission card that arrives takes over from a question nobody is using', () => {
  const first = nextOpen(undefined, [question('q1')], false)
  assert.equal(nextOpen(first, [question('q1'), approval('c1')], false).id, 'c1')
  assert.equal(nextOpen(first, [question('q1'), approval('c1')], true).id, 'q1')
  assert.equal(nextOpen({ ...first, picked: true }, [question('q1'), approval('c1')], false).id, 'q1')
})

test('a permission card never opens in the place of the card just answered', () => {
  const first = nextOpen(undefined, [approval('c1'), approval('c2'), question('q1')], false)
  const after = nextOpen(first, [approval('c2'), question('q1')], false)
  assert.equal(after.id, 'q1')
  const only = nextOpen(nextOpen(undefined, [approval('c1'), approval('c2')], false), [approval('c2')], false)
  assert.equal(only.id, undefined)
  assert.equal(nextOpen(only, [approval('c2')], false).id, undefined)
})

test('a permission card does not open under a pointer or focus that is on the cards', () => {
  assert.equal(nextOpen(undefined, [approval('c1')], true).id, undefined)
  const emptied = nextOpen(nextOpen(undefined, [question('q1')], false), [], false)
  assert.equal(nextOpen(emptied, [approval('c1')], true).id, undefined)
  assert.equal(nextOpen(emptied, [approval('c1')], false).id, 'c1')
})

test('a pointer click on a permission button that just moved there is ignored, a key press is not', () => {
  assert.equal(tooSoon(true, 1_000, 1_200), true)
  assert.equal(tooSoon(true, 1_000, 1_700), false)
  assert.equal(tooSoon(false, 1_000, 1_001), false)
})

test('after an answer focus goes to the next card, else the composer, and never leaves another field', () => {
  assert.deepEqual(focusAfter('lost', 'q2', ['q2', 'q3']), { card: 'q2' })
  assert.deepEqual(focusAfter('here', undefined, ['c2']), { card: 'c2' })
  assert.equal(focusAfter('lost', undefined, []), 'composer')
  assert.equal(focusAfter('away', 'q2', ['q2']), undefined)
})
