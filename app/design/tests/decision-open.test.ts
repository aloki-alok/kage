import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firstCards, focusAfter, nextOpen } from '../decision-open.ts'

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

test('after an answer focus goes to the next card, else the composer, and never leaves another field', () => {
  assert.deepEqual(focusAfter('lost', 'q2', ['q2', 'q3']), { card: 'q2' })
  assert.deepEqual(focusAfter('here', undefined, ['c2']), { card: 'c2' })
  assert.equal(focusAfter('lost', undefined, []), 'composer')
  assert.equal(focusAfter('away', 'q2', ['q2']), undefined)
})

test('three cards show: every permission card, the newest question, then the oldest, and the rest are counted', () => {
  const cards = [question('q1'), question('q2'), question('q3'), question('q4'), approval('c1')]
  const { shown, more } = firstCards(cards, [], false)
  assert.deepEqual([shown.map(c => c.id), more], [['q1', 'q4', 'c1'], 2])
  assert.deepEqual(firstCards(cards, [], true), { shown: cards, more: 0 })
  assert.deepEqual(firstCards(cards.slice(0, 3), [], false), { shown: cards.slice(0, 3), more: 0 })
})

test('a card on screen stays when a permission card or a newer question arrives, since the owner may be typing in it', () => {
  const cards = [question('q1'), question('q2'), question('q3'), question('q4'), approval('c1'), question('q5')]
  const { shown, more } = firstCards(cards, ['q1', 'q2', 'q4'], false)
  assert.deepEqual([shown.map(c => c.id), more], [['q1', 'q2', 'q4', 'c1', 'q5'], 1])
})

test('when a card is answered the next hidden one takes its place', () => {
  const left = [question('q2'), question('q3'), question('q4'), question('q5')]
  assert.deepEqual(firstCards(left, ['q1', 'q2', 'q5'], false).shown.map(c => c.id), ['q2', 'q3', 'q5'])
})
