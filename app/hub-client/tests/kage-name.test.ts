import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shownName } from '../kage-name.ts'

test('the default name has one spelling and a chosen name is shown as typed', () => {
  assert.equal(shownName('kage'), 'Kage')
  assert.equal(shownName(''), 'Kage')
  assert.equal(shownName('sol'), 'sol')
  assert.equal(shownName('kagetwo'), 'kagetwo')
})
