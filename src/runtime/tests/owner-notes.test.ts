import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerNotes } from '../owner-notes.ts'
import { ownerLines } from '../../core/messages.ts'
import { openStore } from '../store.ts'

const DAY = 24 * 3_600_000

test("Kage's notes to the owner are kept oldest first, for a week, and only the newest 200", () => {
  const notes = ownerNotes(openStore(':memory:'))
  notes.add('Slack is down, I restarted it', 0)
  notes.add('A kagelet stopped', DAY)
  assert.deepEqual(notes.list(DAY), [{ at: 0, text: 'Slack is down, I restarted it', kind: 'notice' }, { at: DAY, text: 'A kagelet stopped', kind: 'notice' }])
  assert.deepEqual(notes.list(7 * DAY + 1), [{ at: DAY, text: 'A kagelet stopped', kind: 'notice' }])
  for (let i = 0; i < 205; i++) notes.add(`note ${i}`, 2 * DAY + i)
  const kept = notes.list(2 * DAY + 205)
  assert.equal(kept.length, 200)
  assert.deepEqual([kept[0]?.text, kept.at(-1)?.text], ['note 5', 'note 204'])
})

test('a note the store cannot save is dropped, so the message to the owner still goes out', () => {
  const notes = ownerNotes({ load: () => [], save: () => { throw new Error('disk I/O error') } })
  assert.doesNotThrow(() => notes.add('Slack is down', 0))
})

test('each note keeps the kind of its line, so the app shows an incident, a setup problem or an update as one (#838)', () => {
  const notes = ownerNotes(openStore(':memory:'))
  notes.add(ownerLines.slackDown(), 0)
  notes.add(ownerLines.settingsRejected('bad json'), 1)
  assert.deepEqual(notes.list(1).map(n => n.kind), ['incident', 'setup'])
  assert.deepEqual(notes.list(1).map(n => n.reason), ['slackDown', 'settingsRejected'])
})

test('a note kept before notes had kinds reads as a plain notice', () => {
  const store = openStore(':memory:')
  store.save('owner-notes', [{ at: 0, text: 'old note' }])
  assert.deepEqual(ownerNotes(store).list(1), [{ at: 0, text: 'old note', kind: 'notice' }])
})
