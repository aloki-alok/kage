import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openTarget } from '../talk-open.ts'

test('an app, a web address, or an app with an address can be opened', () => {
  assert.deepEqual(openTarget('Slack'), { app: 'Slack' })
  assert.deepEqual(openTarget('https://www.youtube.com'), { url: 'https://www.youtube.com/' })
  assert.deepEqual(openTarget('Google Chrome https://www.youtube.com/feed'), { app: 'Google Chrome', url: 'https://www.youtube.com/feed' })
})

test('a file, an option, another kind of link or a sentence cannot', () => {
  for (const no of ['', '/etc/passwd', '../x.app', '-n Slack', 'file:///etc/passwd', 'Chrome file:///etc/passwd', 'slack://channel', 'https://user:pass@example.com', 'https://example.com/?q=words', 'https://example.com/#words', `https://example.com/${'a'.repeat(200)}`, 'x'.repeat(70)]) assert.equal(openTarget(no), undefined, no)
})
