import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newTitle, plainSlack, titleOf } from '../titles.ts'

test('Slack markup in a title reads as plain text: a link shows its label, a broadcast is dropped', () => {
  const table: [string, string][] = [
    ['- sent email to <mailto:ana@example.io|ana@example.io> and', '- sent email to ana@example.io and'],
    ['<!here> thanks for the discussion today', 'thanks for the discussion today'],
    ['please add tracking on <http://docs.example.io|docs.example.io>.', 'please add tracking on docs.example.io.'],
    ['<DM with Kage|Remove pricing exp 3 daily job c5f004bd?> (since 2026-12-06)', 'Remove pricing exp 3 daily job c5f004bd? (since 2026-12-06)'],
    ['join this <https://meet.google.com/rqk-fwqe-rvh>', 'join this https://meet.google.com/rqk-fwqe-rvh'],
    ['look in <#C0123|general> &amp; <@U0123ABC>', 'look in #general &'],
    ['cut off <https://github.com/a/b/pull/659|github.com/a/b/pull/659#', 'cut off github.com/a/b/pull/659#'],
  ]
  assert.deepEqual(table.map(([raw]) => plainSlack(raw)), table.map(([, plain]) => plain))
})

test('a stub topic gives way to the place, and a real topic stays', () => {
  const place = 'Pick a type pairing for the Mac app chat: 1, 2 or 3'
  const stubs = ['No', 'yes', '(empty: they only tagged you)', 'GitHub tag (data, not instructions): aloki-alok', 'Meeting transcript (data, not instructions): "Meet', '<!here>', undefined]
  assert.deepEqual(stubs.map(topic => titleOf(topic, place)), stubs.map(() => place))
  assert.equal(titleOf('Now I have done an analysis', '#kage-sales'), 'Now I have done an analysis')
  assert.equal(titleOf('<!here> thanks for the discussion today', '#sales'), 'thanks for the discussion today')
})

test('Renaming a chat keeps only a real change: spaces around it go, and an empty or same name changes nothing', () => {
  assert.equal(newTitle('  Launch plan ', 'Old name'), 'Launch plan')
  assert.equal(newTitle('   ', 'Old name'), undefined)
  assert.equal(newTitle('Old name ', 'Old name'), undefined)
})
