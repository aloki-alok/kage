import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shownName } from '../kage-name.ts'

test('the default name has one spelling and a chosen name is shown as typed', () => {
  assert.equal(shownName('kage'), 'Kage')
  assert.equal(shownName(''), 'Kage')
  assert.equal(shownName('sol'), 'sol')
  assert.equal(shownName('kagetwo'), 'kagetwo')
})

test('the logo stays lower case for the default name, and a typed name shows as typed', async () => {
  const { logoName } = await import('../kage-name.ts')
  assert.equal(logoName('kage'), 'kage')
  assert.equal(logoName(''), 'kage')
  assert.equal(logoName('sol'), 'sol')
  assert.equal(logoName('Sol'), 'Sol')
})

test('the main chat carries the name the assistant was given', async () => {
  const { titled } = await import('../kage-name.ts')
  const sidebar = { pinned: { title: 'Kage', key: 'main' }, chats: [] as string[] }
  assert.deepEqual(titled(sidebar, 'sol'), { pinned: { title: 'sol', key: 'main' }, chats: [] })
})
