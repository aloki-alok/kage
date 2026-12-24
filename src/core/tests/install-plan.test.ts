import { test } from 'node:test'
import assert from 'node:assert/strict'
import { details, fullDisk, serviceFile, STUCK, STEPS } from '../install-plan.ts'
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

test('the details a person copies carry the end of the log and no key', () => {
  const log = [...Array.from({ length: 50 }, (_, i) => `line ${i}`), 'SLACK xoxb-1234-abcd', 'claudeToken: sk-ant-oat01-abc', 'authorization: Bearer abc'].join('\n')
  const got = details({ app: '1.0.0', core: 'none', said: STUCK.silent, cause: 'boom\ntoken=abc', log })
  assert.match(got, /Kage app 1\.0\.0, installed core none\nKage did not start/)
  assert.match(got, /boom[\s\S]*line 49/)
  assert.doesNotMatch(got, /xoxb|sk-ant|Bearer|token=|line 19\n/)
})
