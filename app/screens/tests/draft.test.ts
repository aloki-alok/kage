import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftOf, followSaved, saveFailed, typedDraft } from '../draft.ts'

test('a field follows the saved value when it changes', () => {
  assert.equal(followSaved(draftOf('a'), 'b').text, 'b')
})

test('a failed save keeps the typed text, whether the old value comes back before or after the failure is known', () => {
  const sent = followSaved(typedDraft(draftOf('a'), 'b'), 'b')
  assert.equal(followSaved(saveFailed(sent, 'b'), 'a').text, 'b')
  assert.equal(saveFailed(followSaved(sent, 'a'), 'b').text, 'b')
  assert.equal(followSaved(saveFailed(followSaved(sent, 'a'), 'b'), 'a').text, 'b')
})

test('typing again after a failed save lets the field follow the saved value', () => {
  const failed = saveFailed(draftOf('a'), 'b')
  assert.equal(followSaved(typedDraft(failed, 'a'), 'c').text, 'c')
})
