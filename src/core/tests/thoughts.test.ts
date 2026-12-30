import { test } from 'node:test'
import assert from 'node:assert/strict'
import { doneRow, dueThoughts, findThoughts, keptRow, shownRow, thoughtNote, thoughtRefusal, type Thought } from '../thoughts.ts'
import { trailLine } from '../ledgers.ts'

const tsv = (...rows: string[][]) => rows.map((r, i) => ['2026-12-31T0' + i + ':00:00.000Z', ...r].join('\t')).join('\n')
const t = (id: string, text: string, more: Partial<Thought> = {}): Thought => ({ id, kind: 'note', day: '', text, ...more })

test('a thought keeps its own words, line breaks and tabs included', () => {
  const text = 'the app feels loud\n\tmaybe one screen only?'
  assert.equal(findThoughts(tsv(keptRow(t('a1', text))), '')[0]!.text, text)
})

test('finding goes by the words asked for, best match first, and leaves out what is done', () => {
  const log = tsv(keptRow(t('a1', 'call the bank about the loan')), keptRow(t('a2', 'bank holiday on Friday')), keptRow(t('a3', 'try oat milk')), keptRow(t('a4', 'old bank loan idea')), doneRow('a4'))
  assert.deepEqual(findThoughts(log, 'Bank loan').map(x => x.id), ['a1', 'a2'])
  assert.deepEqual(findThoughts(log, 'zebra'), [])
  assert.deepEqual(findThoughts(log, '').map(x => x.id), ['a3', 'a2', 'a1'], 'with no words, the newest come first')
})

test('a word in Hindi finds only the thought that holds it', () => {
  const log = tsv(keptRow(t('a1', 'नई किताब पढ़नी है')), keptRow(t('a2', 'कल बैंक जाना है')))
  assert.deepEqual(findThoughts(log, 'किताब').map(x => x.id), ['a1'])
})

test('a damaged row is skipped and the others still come back', () => {
  const log = `${tsv(keptRow(t('a1', 'send the deck', { day: '2027-01-02' })))}\n2026-12-31T05:00:00.000Z\tkept\ta2\tnote\t2027-01-02\t"cut off`
  assert.deepEqual(dueThoughts(log, '2027-01-02').map(x => x.id), ['a1'])
})

test('many long thoughts on one day fit in one note, and the rest wait for the next day', () => {
  const log = tsv(...Array.from({ length: 9 }, (_, i) => keptRow(t(`a${i}`, `${i} ${'long '.repeat(700)}`, { day: '2027-01-02' }))))
  const due = dueThoughts(log, '2027-01-02')
  assert.deepEqual(due.map(x => x.id), ['a0', 'a1', 'a2', 'a3', 'a4'])
  assert.ok(thoughtNote(due)!.length < 1800)
  assert.deepEqual(dueThoughts([log, ...due.map(x => ['at', ...shownRow(x.id)].join('\t'))].join('\n'), '2027-01-03').map(x => x.id), ['a5', 'a6', 'a7', 'a8'])
})

test('a thought comes back on its day, once, and never when it has no day or is done', () => {
  const kept = [keptRow(t('a1', 'send the deck', { day: '2027-01-02' })), keptRow(t('a2', 'later', { day: '2027-01-05' })), keptRow(t('a3', 'no day')), keptRow(t('a4', 'dropped', { day: '2027-01-02' })), doneRow('a4')]
  assert.deepEqual(dueThoughts(tsv(...kept), '2027-01-01'), [])
  assert.deepEqual(dueThoughts(tsv(...kept), '2027-01-02').map(x => x.id), ['a1'])
  const shown = tsv(...kept, shownRow('a1'))
  assert.deepEqual(dueThoughts(shown, '2027-01-03'), [])
  assert.equal(findThoughts(shown, 'deck').length, 1, 'it can still be found after it was shown')
})

test('the note names each thought and asks nothing', () => {
  const note = thoughtNote([t('a1', 'send the deck\nto Sam')])!
  assert.match(note, /send the deck to Sam/)
  assert.doesNotMatch(note, /\?/)
  assert.equal(thoughtNote([]), undefined)
})

test('a key, an empty thought and a day that does not exist are refused', () => {
  assert.match(thoughtRefusal('my key is ghp_' + 'a1B2'.repeat(9), '')!, /secret/)
  assert.ok(thoughtRefusal('  ', ''))
  assert.ok(thoughtRefusal('call Sam', '2026-02-31'))
  assert.equal(thoughtRefusal('call Sam', '2026-02-28'), undefined)
})

test('the log says a thought was saved and never what it says', () => {
  const line = trailLine('thoughts', keptRow(t('a1', 'leave the company', { kind: 'todo', day: '2027-01-02' })))
  assert.doesNotMatch(line, /leave|company/)
  assert.match(line, /thoughts: kept/)
})
