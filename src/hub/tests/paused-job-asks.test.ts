import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openWaiting, tsvRow } from '../../core/ledgers.ts'
import { askPausedJob, closePausedJob, editedScriptAsked } from '../paused-job-asks.ts'

const JOB = { id: 'ab12cd34', key: 'D1:', prompt: 'Paper stock watch for Ada (asked 2026-01-05). The probe /home/ada/watch reports counts.' }
const WHY = 'Job ab12cd34 is paused: its probe is refused, changed or missing: /home/ada/watch. To bring it back, run `kage schedule resume ab12cd34`.'

function ledger(text = '') {
  const kept = { text }
  return { add: (_: 'waiting', cells: string[]) => { kept.text += tsvRow(['2026-12-30T01:00:00.000Z', ...cells]) }, text: () => kept.text }
}

test('a paused job asks in plain words, with no id, path or command to look up before the owner can answer', () => {
  const l = ledger()
  askPausedJob(l, JOB, WHY)
  const [ask] = openWaiting(l.text())
  assert.equal(ask!.what, 'Bring back “Paper stock watch for Ada”? (job ab12cd34)')
  assert.equal(ask!.options, undefined)
  assert.match(ask!.brief!.pick, /command .* in your DM/)
  assert.match(ask!.brief!.now, /script changed or is missing/)
  assert.doesNotMatch(Object.values(ask!.brief!).join(' '), /ab12cd34|\/home|`/)
})

test('a job that lacks a tool says so, not that its script changed', () => {
  const l = ledger()
  askPausedJob(l, JOB, "Job ab12cd34 is paused: its runs have a teammate's trust, which cannot use Bash.")
  assert.match(openWaiting(l.text())[0]!.brief!.now, /tool it may not use/)
})

test('it asks once, and closes when the job runs again, also a question written the old way', () => {
  const l = ledger(tsvRow(['2026-12-27T01:00:00.000Z', 'open', 'D1:', '', WHY]))
  askPausedJob(l, JOB, WHY)
  askPausedJob(l, JOB, WHY)
  assert.equal(openWaiting(l.text()).length, 1)
  closePausedJob(l, JOB.key, JOB.id)
  assert.deepEqual(openWaiting(l.text()), [])
  askPausedJob(l, JOB, WHY)
  closePausedJob(l, JOB.key, 'ffffffff')
  assert.equal(openWaiting(l.text()).length, 1)
  closePausedJob(l, JOB.key, JOB.id)
  assert.deepEqual(openWaiting(l.text()), [])
})

test('the job is named by its first sentence, and an odd prompt gets a plain name', () => {
  const named = (prompt: string) => { const l = ledger(); askPausedJob(l, { ...JOB, prompt }, WHY); return openWaiting(l.text())[0]!.what.match(/“(.*)”/)![1] }
  assert.equal(named('Watch: the pricing page. Tell me when it moves.'), 'Watch: the pricing page')
  assert.equal(named('Every hour, check the listings'), 'Every hour, check the listings')
  assert.equal(named('Check e.g. the pricing page'), 'Check e.g. the pricing page')
  assert.equal(named('Run /home/ada/watch.py and report'), 'a scheduled check')
  assert.equal(named(' '), 'a scheduled check')
})

test('an edited script that needs the owner asks with two answers that both work, and says what it does now', () => {
  const l = ledger(), what = 'Let “Paper stock watch for Ada” run its edited script? (job ab12cd34)'
  askPausedJob(l, JOB, WHY)
  askPausedJob(l, JOB, WHY, 'It now emails every customer.')
  const open = openWaiting(l.text())
  assert.deepEqual(open.map(i => [i.what, i.options, i.brief!.now]), [[what, ['Let it run', 'Remove the check'], 'It now emails every customer.']])
  askPausedJob(l, JOB, WHY, 'x'.repeat(500))
  assert.equal(openWaiting(l.text())[0]!.brief!.now.length, 240)
  assert.equal(editedScriptAsked(l, JOB), true)
  askPausedJob(l, JOB, WHY)
  assert.deepEqual([openWaiting(l.text()).length, openWaiting(l.text())[0]!.what.startsWith('Bring back'), editedScriptAsked(l, JOB)], [1, true, false])
  closePausedJob(l, JOB.key, JOB.id)
  assert.deepEqual(openWaiting(l.text()), [])
})
