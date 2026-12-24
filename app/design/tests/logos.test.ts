import { test } from 'node:test'
import assert from 'node:assert/strict'
import { glyphForConnector, logoFor } from '../logos.ts'

test('a connector with a brand logo gets its file, and one without gets none', () => {
  const table: [string, string | undefined][] = [['slack', '/logos/slack.svg'], ['github', '/logos/github.svg'], ['email', '/logos/gmail.svg'], ['whatsapp', '/logos/whatsapp.svg'], ['chrome', '/logos/chrome.svg'], ['calendar', '/logos/googlecalendar.svg'], ['google', '/logos/gmail.svg'], ['voice', undefined], ['mac', undefined]]
  assert.deepEqual(table.map(([name]) => logoFor(name)), table.map(([, file]) => file))
})

test('a connector without a brand logo shows its own glyph, and an unknown one shows none', () => {
  const table: [string, string | undefined][] = [['voice', 'call'], ['siri', 'siri'], ['mac', 'mac'], ['sms', 'dm'], ['meeting', 'meet'], ['jev', undefined], ['slack', undefined]]
  assert.deepEqual(table.map(([name]) => glyphForConnector(name)), table.map(([, glyph]) => glyph))
})
