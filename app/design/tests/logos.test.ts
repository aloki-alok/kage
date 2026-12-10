import { test } from 'node:test'
import assert from 'node:assert/strict'
import { logoFor } from '../logos.ts'

test('a connector with a brand logo gets its file, and one without gets none', () => {
  const table: [string, string | undefined][] = [['slack', '/logos/slack.svg'], ['github', '/logos/github.svg'], ['email', '/logos/gmail.svg'], ['whatsapp', '/logos/whatsapp.svg'], ['chrome', '/logos/chrome.svg'], ['calendar', '/logos/googlecalendar.svg'], ['google', '/logos/gmail.svg'], ['voice', undefined], ['mac', undefined]]
  assert.deepEqual(table.map(([name]) => logoFor(name)), table.map(([, file]) => file))
})
