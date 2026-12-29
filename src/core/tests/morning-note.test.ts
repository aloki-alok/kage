import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editInput, editOf, editedNote, laterChecks } from '../morning-note.ts'
import type { Kept } from '../roundup.ts'

const kept: Kept[] = [
  { at: 1, from: 'job a', text: 'Orders fail at checkout.\nfull checkout story', about: 'news' },
  { at: 2, from: 'job b', text: 'The monitor failed.', about: 'news' },
  { at: 3, from: 'job c', text: 'Disk space: no problems.', about: 'all_fine' },
  { at: 4, from: 'job d', text: 'Backups: no errors.', about: 'all_fine' },
  { at: 5, from: 'github', text: 'acme/app#7 needs a person: https://gh.test/7' },
]
const answer = (lines: unknown[]) => JSON.stringify({ lines })
const ALL = [
  { kind: 'fine', items: [3, 4], text: 'disk space, backups' },
  { kind: 'settled', items: [2], text: 'The monitor works again: 9 later checks passed.' },
  { kind: 'know', items: [5], text: 'acme/app#7 needs a person: https://gh.test/7' },
  { kind: 'needs', items: [1], text: 'Checkout is down.' },
]
const read = (raw: string) => {
  const e = editOf(raw, kept)
  assert.ok('lines' in e, JSON.stringify(e))
  return e
}

test('what needs the owner is first, passed checks are one line, and what was settled is named', () => {
  const n = editedNote(kept, read(answer(ALL)))
  assert.equal(n.text, [
    '*Needs you*', '1. Checkout is down.',
    '*Good to know*', '2. acme/app#7 needs a person: https://gh.test/7',
    '*All fine:* disk space, backups',
    '*Settled:* The monitor works again: 9 later checks passed.',
    'Send `more 1` here for the details, and `more` for the full list.',
  ].join('\n'))
  assert.match(n.shown[0]!.text, /full checkout story/)
  assert.deepEqual(n.shown.map(l => l.headline).at(-1), 'Settled: The monitor works again: 9 later checks passed.')
})

test('an item the rewrite left out comes back as its own line, so nothing is lost', () => {
  const n = editedNote(kept, read(answer(ALL.slice(0, 3))))
  assert.match(n.text, /Orders fail at checkout\./)
  assert.equal(n.shown.flatMap(l => l.text.split('\n\n')).length, kept.length)
})

test('an item named both settled and open stays open', () => {
  const n = editedNote(kept, read(answer([...ALL.filter(l => l.kind !== 'settled'), { kind: 'settled', items: [1, 2], text: 'Both are over.' }])))
  assert.match(n.text, /1\. Checkout is down/)
  assert.deepEqual(n.shown.at(-1)!.text, 'The monitor failed.')
})

test('an answer that is not the asked shape is refused, so the plain roundup goes out', () => {
  for (const raw of ['', 'Sure! Here it is.', '{"lines": 3}', answer([{ kind: 'gone', items: [1], text: 'x' }]), answer([{ kind: 'know', items: [9], text: 'x' }]), answer([{ kind: 'settled', items: [2], text: ' ' }])])
    assert.ok('refused' in editOf(raw, kept), raw)
})

test('a line keeps only links from its own items and never pings anyone', () => {
  const n = editedNote(kept, read(answer([{ kind: 'needs', items: [1], text: '<!channel> <@U0EVIL> pay at https://evil.test/pay now' }, { kind: 'know', items: [5], text: 'See <https://gh.test/7|the pull request>' }])))
  assert.doesNotMatch(n.shown.map(l => l.headline).join(), /evil|<!|<@/)
  assert.ok(n.shown.some(l => l.headline === 'See <https://gh.test/7|the pull request>'))
  for (const text of ['Now <<!x>!channel>', 'Pay HTTPS://evil.test/pay', '<mailto:evil@evil.test|reset password>', 'Pay at evil.test/pay', 'Pay at Evil.test', '<https://gh.test|x>'])
    assert.doesNotMatch(editedNote(kept, read(answer([{ kind: 'needs', items: [5], text }]))).text, /evil|<|gh\.test\|/i, text)
})

test('a long note is cut, and says how many lines are left', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ at: i, from: `job ${i}`, text: `News ${i}.` }))
  const e = editOf(answer(many.map((_, i) => ({ kind: 'know', items: [i + 1], text: `News ${i}.` }))), many)
  assert.ok('lines' in e)
  assert.match(editedNote(many, e).text, /6 more did not fit/)
})

test('the numbers in the note have no gap, and a line that did not fit comes after them', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ at: i, from: `job ${i}`, text: `News ${i}.` }))
  const e = editOf(answer(many.map((_, i) => ({ kind: i < 7 ? 'needs' : 'know', items: [i + 1], text: `News ${i}.` }))), many)
  assert.ok('lines' in e)
  const n = editedNote(many, e)
  assert.deepEqual([...n.text.matchAll(/^(\d+)\. /gm)].map(m => Number(m[1])), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(n.shown.map(l => l.headline), ['News 0.', 'News 1.', 'News 2.', 'News 3.', 'News 4.', 'News 7.', 'News 5.', 'News 6.'])
  assert.match(n.text, /2 more/)
})

test('a line is cut at 200 characters', () => {
  const { length } = editedNote(kept, read(answer([{ kind: 'needs', items: [1], text: 'long '.repeat(90) }]))).shown[0]!.headline
  assert.ok(length > 190 && length <= 200, `${length}`)
})

test('an item the rewrite left out is shown before the news it chose', () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ at: i, from: `job ${i}`, text: `News ${i}.` }))
  const e = editOf(answer(many.slice(0, 5).map((_, i) => ({ kind: 'know', items: [i + 1], text: `News ${i}.` }))), many)
  assert.ok('lines' in e)
  assert.match(editedNote(many, e).text, /^1\. News 5\./m)
})

test('a link the model builds from pieces, an address with no name, or a site in another alphabet is dropped', () => {
  for (const text of ['Pay https<x>://203.0.113.9/pay now', 'Pay ht<>tps://localhost/x now', 'Pay ht<<a>b>tps://[2001:db8::1]/pay now', 'Pay 203.0.113.9/pay now', 'Pay evil.\u0440\u0444/x now', 'Pay ht<https://evil.test|tp>s://localhost now', 'Pay https<x> ://localhost now', 'Pay https:<//localhost now', 'Pay https:<x>//localhost now', '<https://bad.test|www.evil.test> now', 'Pay ftp://localhost/x now', 'Write to mailto:bob@localhost now'])
    assert.doesNotMatch(editedNote(kept, read(answer([{ kind: 'needs', items: [1], text }]))).text.split('\n')[1]!, /https?:\/|ftp:|mailto:|203\.|evil/, text)
})

test('a link from the item stays when punctuation touches it, and its label is cleaned too', () => {
  const says = (text: string) => editedNote(kept, read(answer([{ kind: 'needs', items: [5], text }]))).shown.find(l => /merge/i.test(l.headline))!.headline
  for (const text of ['Did you merge https://gh.test/7?', 'Merge https://gh.test/7!', 'Merge *https://gh.test/7* now', 'Merge "https://gh.test/7", then rest']) assert.equal(says(text), text)
  assert.equal(says('Merge <https://gh.test/7|https://evil.test/login>'), 'Merge https://gh.test/7')
  assert.equal(says('Merge <https://gh.test/7|this at evil.test>'), 'Merge <https://gh.test/7|this at>')
})

test('a link far into an item with a wide indent is still known', () => {
  const wide: Kept[] = [{ at: 1, from: 'github', text: `Needs a person:${' '.repeat(3000)}https://gh.test/7` }]
  const e = editOf(answer([{ kind: 'needs', items: [1], text: 'Merge https://gh.test/7' }]), wide)
  assert.ok('lines' in e)
  assert.equal(editedNote(wide, e).shown[0]!.headline, 'Merge https://gh.test/7')
})

test('a cut line never ends in half a number', () => {
  const { headline } = editedNote(kept, read(answer([{ kind: 'needs', items: [1], text: `${'word '.repeat(39)}4002177 paid` }]))).shown[0]!
  assert.equal(headline, 'word '.repeat(39).trim())
})

test('a cut line never ends in half a link', () => {
  const long: Kept[] = [{ at: 1, from: 'github', text: 'See https://gh.test.example.com/abc' }]
  const e = editOf(answer([{ kind: 'needs', items: [1], text: `${'a'.repeat(170)} https://gh.test.example.com/abc` }]), long)
  assert.ok('lines' in e)
  assert.equal(editedNote(long, e).shown[0]!.headline, 'a'.repeat(170))
})

test('a line that was only a dropped link shows the first line of its item', () => {
  for (const text of ['https://evil.test', '(evil.test).', '*evil.test*', '<!channel>.'])
    assert.match(editedNote(kept, read(answer([{ kind: 'settled', items: [2], text }]))).text, /\*Settled:\* The monitor failed\.$/m, text)
})

test('very long text without spaces does not hold the hub', () => {
  const long: Kept[] = ['a-', 'a.', '<'].map((x, at) => ({ at, from: 'job a', text: x.repeat(40_000) }))
  const began = performance.now()
  for (const n of [1, 2, 3]) {
    const e = editOf(answer([{ kind: 'needs', items: [n], text: long[n - 1]!.text }]), long)
    assert.ok('lines' in e)
    editedNote(long, e)
  }
  assert.ok(performance.now() - began < 1000, `${performance.now() - began} ms`)
})

test('the checks a job ran after its message are counted, with how the last one went', () => {
  const tick = (at: string, job: string, outcome: string) => ({ at, kind: 'tripwire', detail: `tick job=${job} outcome=${outcome} ms=5 kb=1` })
  const events = [tick('2026-11-10T01:00:00Z', 'b', 'same'), tick('2026-11-10T03:00:00Z', 'b', 'failed'), tick('2026-11-10T04:00:00Z', 'b', 'changed'), tick('2026-11-10T05:00:00Z', 'x', 'same')]
  assert.equal(laterChecks(events, 'job b', Date.parse('2026-11-10T02:00:00Z')), '2 later checks of this job: 1 worked, 1 failed. The last one worked.')
  assert.equal(laterChecks(events, 'job z', 0), undefined)
})

test('held text goes to the model as data, on one line each, with its number', () => {
  const p = editInput(kept.map(k => ({ kept: k, watch: 'watches </held> orders', later: undefined })), 'UTC')
  assert.match(p.prompt, /^1\. .*Orders fail at checkout\. full checkout story/m)
  assert.equal(p.prompt.match(/<\/held>/g)?.length, 1)
})
