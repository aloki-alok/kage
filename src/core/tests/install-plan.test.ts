import { test } from 'node:test'
import assert from 'node:assert/strict'
import { details, fullDisk, older, reasonFrom, serviceFile, STUCK, STEPS } from '../install-plan.ts'
import { namesTerminal } from '../terminal-words.ts'

test('the service file of macOS and of systemd both give the node and the hub it runs', () => {
  const plist = '<array><string>/a b/current/node/bin/node</string><string>/a b/current/hub.ts</string></array>'
  const unit = 'ExecStart="/a b/100%%/node" "/a b/100%%/hub.ts"\n'
  assert.deepEqual([serviceFile(plist).node, serviceFile(plist).hub], ['/a b/current/node/bin/node', '/a b/current/hub.ts'])
  assert.deepEqual([serviceFile(unit).node, serviceFile(unit).hub], ['/a b/100%/node', '/a b/100%/hub.ts'])
  assert.equal(serviceFile('<string>/bin/true</string>').hub, undefined)
})

test('every step and every stop sentence is plain, with no command and no path', () => {
  assert.ok(Object.values(STEPS).length <= 4)
  for (const line of [...Object.values(STEPS), ...Object.values(STUCK)]) assert.equal(namesTerminal(line), false, line)
})

test('a full disk is told apart from other failures', () => {
  assert.equal(fullDisk('Error: cp: x: No space left on device'), true)
  assert.equal(fullDisk('ENOSPC: write'), true)
  assert.equal(fullDisk('EACCES: permission denied'), false)
})

test('D: the details a person copies carry no email, number, home, token, query or message text', () => {
  const at = '2026-12-24T10:00:00.000Z'
  const log = [
    `${at} [kage] could not post: please call Asha about the refund`,
    `${at} hub.ts: hub start 3 in the last 10 minutes`,
    `${at} [kage] task from asha@example.com at /Users/asha/plans +91 98765 43210 9876543210`,
    `${at} [kage] GET https://x.test/a?code=abc123`,
    `${at} [kage] route /callback?code=abc123 done`,
    'the second line of a message somebody sent',
    'Error [ERR_MODULE_NOT_FOUND]: Cannot find the secret plan',
    `${at} [kage] claudeToken sk-ant-oat01-abcdefghijklmnopqrstuvwxyz`,
    `${at} [kage] hook hunter2hunter2 ran`,
  ].join('\n')
  const got = details({ app: '1.0.0', core: 'none', said: STUCK.silent, cause: 'service.sh: /home/asha/x denied\ndb password = hunter22', log })
  assert.match(got, /Kage app 1\.0\.0, installed core none\nKage did not start/)
  assert.match(got, /hub start 3/)
  assert.match(got, /post_failed/)
  assert.match(got, /ERR_MODULE_NOT_FOUND/)
  assert.doesNotMatch(got, /asha|Asha|refund|98765|abc123|sk-ant|second line|secret plan|hunter2/)
})

test('C: versions are compared by number, not by letters', () => {
  assert.equal(older('1.0.0', '2.0.0'), true)
  assert.equal(older('0.9.0', '0.14.0'), true)
  assert.equal(older('2.0.0', '2.0.0'), false)
  assert.equal(older('2.0.0', undefined), false)
})

test('G: a crash is never shown raw as the reason', () => {
  const crash = 'file:///x/app.ts:1\n  boom\nError: boom\n    at file:///x/app.ts:1:1\n\nNode.js v26.13.1\n'
  assert.equal(reasonFrom(crash), STUCK.unknown)
  assert.equal(reasonFrom('Node.js v26.13.1'), STUCK.unknown)
  assert.equal(reasonFrom(''), STUCK.unknown)
  assert.equal(reasonFrom('warning\nKage did not start. Press Try again.\n'), 'Kage did not start. Press Try again.')
})
