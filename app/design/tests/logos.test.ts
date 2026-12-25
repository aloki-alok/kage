import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ICONS } from '../icons.ts'
import { glyphForConnector, logoFor } from '../logos.ts'

test('a connector with a brand logo gets its file, and one without gets none', () => {
  const table: [string, string | undefined][] = [['slack', '/logos/slack.svg'], ['github', '/logos/github.svg'], ['email', '/logos/gmail.svg'], ['whatsapp', '/logos/whatsapp.svg'], ['chrome', '/logos/chrome.svg'], ['calendar', '/logos/googlecalendar.svg'], ['google', '/logos/google.svg'], ['siri', '/logos/siri.svg'], ['jev', '/logos/jev.png'], ['voice', undefined], ['mac', undefined]]
  assert.deepEqual(table.map(([name]) => logoFor(name)), table.map(([, file]) => file))
})

test('a connector without a brand logo shows its own glyph, and an unknown one shows none', () => {
  const table: [string, string | undefined][] = [['voice', 'call'], ['mac', 'mac'], ['sms', 'dm'], ['meeting', 'meet'], ['slack', undefined]]
  assert.deepEqual(table.map(([name]) => glyphForConnector(name)), table.map(([, glyph]) => glyph))
})

test('every part of an icon starts from its own place, not from where the last part ended', () => {
  assert.deepEqual(Object.entries(ICONS).filter(([, path]) => / m/.test(path)).map(([name]) => name), [])
})
