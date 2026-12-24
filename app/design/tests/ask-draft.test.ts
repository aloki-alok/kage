import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askDraft } from '../ask-draft.ts'

test('a name typed and not saved is there when the field opens again', () => {
  const draft = askDraft('Rename chat', 'Old name')
  draft.keep('New na')
  assert.equal(askDraft('Rename chat', 'Old name').value(), 'New na')
  assert.equal(askDraft('Rename chat', 'Another chat').value(), 'Another chat')
  askDraft('Rename chat', 'Old name').drop()
  assert.equal(askDraft('Rename chat', 'Old name').value(), 'Old name')
})
