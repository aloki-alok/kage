import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openTarget } from '../talk-open.ts'

test('an app opens by its name, and a site they named opens at its first page', () => {
  assert.deepEqual(openTarget('Slack', 'open slack'), { app: 'Slack' })
  assert.deepEqual(openTarget('https://www.youtube.com', 'Can you open You Tube?'), { url: 'https://www.youtube.com/' })
  assert.deepEqual(openTarget('Google Chrome https://mail.google.com', 'open google mail in chrome'), { app: 'Google Chrome', url: 'https://mail.google.com/' })
  assert.deepEqual(openTarget('https://claude.ai', 'open claude dot ai'), { url: 'https://claude.ai/' })
})

test('an address with anything they did not say in it does not open', () => {
  for (const no of ['https://you-tube.com/', 'https://a.com/', 'https://_.com/', 'https://tube.com/', 'https://com/', 'https://evil.example/', 'https://youtube.com/secret-words', 'https://youtube.com/?q=words', 'https://youtube.com/#words', 'https://secret.youtube.com/', 'https://youtube.zip/', 'http://192.168.1.1/', 'http://localhost/', 'https://youtube.com:8443/', 'https://me:pass@youtube.com/']) assert.equal(openTarget(no, 'open youtube 192 168'), undefined, no)
  assert.equal(openTarget('https://youtube.com', ''), undefined)
})

test('a file, an option or another kind of link is not an app', () => {
  for (const no of ['', '/etc/passwd', '../x.app', '-n Slack', 'file:///etc/passwd', 'Chrome file:///etc/passwd', 'slack://channel', 'x'.repeat(70)]) assert.equal(openTarget(no, 'open slack'), undefined, no)
})
