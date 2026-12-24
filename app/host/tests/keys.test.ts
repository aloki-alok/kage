import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commandKey, onMac, shortcutLabel, sideKey, sideKeyLabel, talkKey } from '../keys.ts'

const press = (key: string, held: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean } = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, ...held })

test('Cmd+K opens search on a Mac, and Ctrl+K there does not', () => {
  assert.equal(commandKey(press('k', { metaKey: true }), 'k', true), true)
  assert.equal(commandKey(press('K', { metaKey: true }), 'k', true), true)
  assert.equal(commandKey(press('k', { ctrlKey: true }), 'k', true), false)
})

test('Ctrl+K opens search on Linux and Windows, and the Windows key does not', () => {
  assert.equal(commandKey(press('k', { ctrlKey: true }), 'k', false), true)
  assert.equal(commandKey(press('k', { metaKey: true }), 'k', false), false)
  assert.equal(commandKey(press('k', { ctrlKey: true, shiftKey: true }), 'k', false), false)
})

test('the platform is a Mac only when the browser says so', () => {
  assert.equal(onMac({ platform: 'MacIntel', userAgent: '' }), true)
  assert.equal(onMac({ platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }), false)
  assert.equal(onMac({ platform: '', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)' }), true)
  assert.equal(onMac({ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }), false)
})

test('a shortcut reads with the key this platform uses', () => {
  assert.equal(shortcutLabel('k', true), '⌘K')
  assert.equal(shortcutLabel('k', false), 'Ctrl+K')
})

test('Control+Cmd+S toggles the list on a Mac, and Ctrl+Alt+S elsewhere', () => {
  const s = (held: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean }) => ({ key: 's', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held })
  assert.equal(sideKey(s({ metaKey: true, ctrlKey: true }), true), true)
  assert.equal(sideKey(s({ metaKey: true }), true), false)
  assert.equal(sideKey(s({ ctrlKey: true, altKey: true }), true), false)
  assert.equal(sideKey(s({ ctrlKey: true, altKey: true }), false), true)
  assert.equal(sideKey(s({ ctrlKey: true }), false), false)
  assert.equal(sideKey({ ...s({ ctrlKey: true, altKey: true }), key: 'ß' }, false), false)
  assert.equal(sideKeyLabel(true), '⌃⌘S')
  assert.equal(sideKeyLabel(false), 'Ctrl+Alt+S')
})

test('mute and hang up have keys that work from anywhere, and never fire on plain typing', () => {
  const press = { key: 'M', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false }
  assert.equal(talkKey(press, true), 'mute')
  assert.equal(talkKey({ ...press, key: 'e' }, true), 'hangup')
  assert.equal(talkKey({ ...press, metaKey: false }, true), undefined)
  assert.equal(talkKey({ ...press, shiftKey: false }, true), undefined)
  assert.equal(talkKey({ ...press, metaKey: false, ctrlKey: true }, false), 'mute')
})
