import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardMarks } from '../card-marks.ts'

function setup() {
  const kept = new Map<string, unknown>(), edits: string[][] = [], open = new Set<string>()
  const clock = { now: 1_000_000_000_000 }, slack = { down: false, gone: false }
  const marks = cardMarks({
    saved: { load: k => kept.get(k), save: (k, v) => void kept.set(k, v) }, now: () => clock.now, open: () => open,
    edit: async (channel, ts, text) => { if (slack.down) throw new Error('down'); if (slack.gone) throw Object.assign(new Error('gone'), { data: { error: 'message_not_found' } }); edits.push([channel, ts, text]) },
  })
  const post = (id: string) => { open.add(id); marks.posted({ id, tool: 'mcp__github__merge_pull_request', channel: 'D1', ts: '1.1', body: '```merge 12```' }); marks.posted({ id, tool: 'mcp__github__merge_pull_request', channel: 'C1', ts: '2.2' }) }
  return { marks, edits, open, clock, slack, post }
}

test('a card answered anywhere changes in every place it was posted, once', async () => {
  const s = setup()
  s.post('abcde')
  await s.marks.sweep()
  assert.deepEqual(s.edits, [])
  s.open.delete('abcde'); s.marks.answered('abcde', 'allow')
  await s.marks.sweep(); await s.marks.sweep()
  assert.deepEqual(s.edits, [['D1', '1.1', '*Approved:* merge pull request\n```merge 12```'], ['C1', '2.2', '*Approved:* merge pull request']])
})

test('a card nobody answered says it no longer waits, but not in the moment before it is listed as open', async () => {
  const s = setup()
  s.post('abcde'); s.open.clear()
  await s.marks.sweep()
  assert.deepEqual(s.edits, [])
  s.clock.now += 2 * 60_000
  await s.marks.sweep()
  assert.match(s.edits[0]![2]!, /^\*No longer waiting:\* merge pull request/)
})

test('a card that still waits keeps its words, however long it waits', async () => {
  const s = setup()
  s.post('abcde')
  s.clock.now += 3 * 3_600_000
  await s.marks.sweep()
  assert.deepEqual(s.edits, [])
})

test('a card deleted from Slack is let go at the first try', async () => {
  const s = setup()
  s.post('abcde'); s.open.clear(); s.marks.answered('abcde', 'allow'); s.slack.gone = true
  await s.marks.sweep()
  s.slack.gone = false
  await s.marks.sweep()
  assert.deepEqual(s.edits, [])
})

test('an edit that did not reach Slack is tried again', async () => {
  const s = setup()
  s.post('abcde'); s.open.clear(); s.marks.answered('abcde', 'deny'); s.slack.down = true
  await s.marks.sweep()
  s.slack.down = false
  await s.marks.sweep()
  assert.deepEqual(s.edits.map(e => e[2]!.split('\n')[0]), ['*Denied:* merge pull request', '*Denied:* merge pull request'])
})

test('a late answer is told what already happened, and never to do the task again', () => {
  const s = setup()
  s.marks.answered('abcde', 'allow'); s.marks.answered('fghij', 'deny')
  assert.equal(s.marks.lateWords('abcde'), 'You already approved this one. There is nothing more to do.')
  assert.equal(s.marks.lateWords('fghij'), 'You already said no to this one, so it did not run.')
  assert.equal(s.marks.lateWords('zzzzz'), undefined)
})
