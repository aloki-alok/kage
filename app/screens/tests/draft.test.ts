import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftOf, followSaved, saveFailed, typedDraft } from '../draft.ts'

test('a field follows the saved value when it changes', () => {
  assert.equal(followSaved(draftOf('a'), 'b').text, 'b')
})

test('a failed save keeps the typed text, whether the old value comes back before or after the failure is known', () => {
  const save = Symbol(), sent = followSaved(typedDraft(draftOf('a'), 'b', save), 'b')
  assert.equal(followSaved(saveFailed(sent, 'b', save), 'a').text, 'b')
  assert.equal(saveFailed(followSaved(sent, 'a'), 'b', save).text, 'b')
  assert.equal(followSaved(saveFailed(followSaved(sent, 'a'), 'b', save), 'a').text, 'b')
})

test('typing again after a failed save lets the field follow the saved value', () => {
  const save = Symbol(), failed = saveFailed(typedDraft(draftOf('a'), 'b', save), 'b', save)
  assert.equal(followSaved(typedDraft(failed, 'a'), 'c').text, 'c')
})

test('a save that fails late never puts its older text over what was typed or sent after it', () => {
  const first = Symbol(), second = Symbol(), sent = followSaved(typedDraft(draftOf('a'), 'b', first), 'b')
  const sentAgain = followSaved(typedDraft(sent, 'c', second), 'c')
  assert.equal(followSaved(saveFailed(sentAgain, 'b', first), 'c').text, 'c')
  assert.equal(saveFailed(sentAgain, 'c', second).failed, true)
  assert.equal(saveFailed(typedDraft(sent, 'bc'), 'b', first).text, 'bc')
})
