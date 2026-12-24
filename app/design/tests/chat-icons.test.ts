import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHAT_ICONS, isChatIcon } from '../chat-icons.ts'
import { ICONS } from '../icons.ts'

test('every icon a chat can have is drawn, named, and offered once', () => {
  assert.ok(CHAT_ICONS.length >= 24)
  assert.equal(new Set(CHAT_ICONS.map(i => i.name)).size, CHAT_ICONS.length)
  assert.equal(new Set(CHAT_ICONS.map(i => i.title)).size, CHAT_ICONS.length)
  for (const { name, title } of CHAT_ICONS) assert.ok(ICONS[name] && title, name)
})

test('a saved icon is taken only when it is one a chat can have', () => {
  assert.equal(isChatIcon('rocket'), true)
  assert.equal(isChatIcon('hangup'), false)
  assert.equal(isChatIcon('toString'), false)
  assert.equal(isChatIcon(undefined), false)
})
