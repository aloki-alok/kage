import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileKind } from '../file-kind.ts'

test('a file kind comes from its type first, then its name', () => {
  assert.equal(fileKind('report.pdf'), 'pdf')
  assert.equal(fileKind('scan', 'application/pdf'), 'pdf')
  assert.equal(fileKind('shot.PNG'), 'picture')
  assert.equal(fileKind('notes.md'), 'text')
  assert.equal(fileKind('logs.zip'), 'archive')
  assert.equal(fileKind('data.csv'), 'sheet')
  assert.equal(fileKind('thing.bin'), 'other')
  assert.equal(fileKind('no-extension'), 'other')
})
