import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roundupMore, roundupNote, type Kept } from '../roundup.ts'

const kept = (from: string, text: string, at = 1): Kept => ({ at, from, text })

test('nothing kept means no roundup', () => assert.equal(roundupNote([]), undefined))

test('each source gets one numbered line with its newest headline, and says how many it stands for', () => {
  const note = roundupNote([kept('job a', '*Old headline*\nold detail', 1), kept('job b', 'Two PRs wait. They need a look.', 2), kept('job a', '*New headline*\nnew detail', 3)])!
  assert.deepEqual(note.text.split('\n'), ['*Roundup*', '1. New headline (2 updates)', '2. Two PRs wait.', 'Send `more 1` here for the details.'])
})

test('a roundup never shows more than five lines of news, and says how many sources it left out', () => {
  const note = roundupNote(Array.from({ length: 9 }, (_, i) => kept(`job ${i}`, `News ${i}.`, i)))!
  const lines = note.text.split('\n')
  assert.equal(lines.filter(l => /^\d\./.test(l)).length, 5)
  assert.match(lines.at(-1)!, /`more 1`.*`more` lists the other 4/)
  assert.equal(note.shown.length, 9)
})

test('a long headline is cut, so one line stays one line', () => {
  const line = roundupNote([kept('job a', `${'word '.repeat(80)}`)])!.text.split('\n')[1]!
  assert.ok(line.length <= 170, String(line.length))
})

test('more with a number gives every kept text of that source, and more alone lists every source', () => {
  const { shown } = roundupNote([kept('job a', 'One.\ndetail one', 1), kept('job a', 'Two.\ndetail two', 2), kept('job b', 'Three.', 3)])!
  assert.equal(roundupMore(shown, 2), 'One.\ndetail one\n\nTwo.\ndetail two')
  assert.equal(roundupMore(shown, undefined), '1. Three.\n2. Two. (2 updates)')
  assert.match(roundupMore(shown, 7), /no line 7/)
})

test('news from jobs comes before Kage\'s own upkeep, however fresh the upkeep is', () => {
  const r = roundupNote([{ at: 1, from: 'job ab12', text: 'Sales are up.' }, { at: 9, from: 'nightly review', text: 'Learned: nothing new.' }])!
  assert.deepEqual(r.shown.map(l => l.headline), ['Sales are up.', 'Learned: nothing new.'])
})

test('a first line that only introduces the news takes the next line with it', () => {
  const r = roundupNote([{ at: 1, from: 'job ab12', text: 'Sale watch:\n\n• 3 purchases today.\n• 1 refund.' }])!
  assert.equal(r.shown[0]!.headline, 'Sale watch: 3 purchases today.')
})

test('a headline reads on past every opening line that ends in a colon', () => {
  assert.match(roundupNote([{ at: 1, from: 'job a', text: 'Queue watch:\nLast 24 h:\n• 3 calls were stuck.\nMore below.' }])!.text, /1\. Queue watch: Last 24 h: 3 calls were stuck\.\n/)
})

test('a passed check comes after news, however new it is', () => {
  const note = roundupNote([{ ...kept('job a', 'Credits ran out.', 1), about: 'news' }, { ...kept('job b', 'No problems.', 2), about: 'all_fine' }])!
  assert.deepEqual(note.text.split('\n').slice(1, 3), ['1. Credits ran out.', '2. No problems.'])
})
