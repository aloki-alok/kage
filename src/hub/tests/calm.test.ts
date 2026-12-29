import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calmNotices } from '../calm.ts'
import { ownerLines, ownerNotice } from '../../core/messages.ts'

function setup(on = true, saves = true) {
  const kept = new Map<string, unknown>(), logged: string[] = []
  const saved = { load: (k: string) => kept.get(k), save: (k: string, v: unknown) => { if (!saves) throw new Error('disk full'); kept.set(k, v) } }
  return { logged, calm: calmNotices({ hide: (s: string) => s, saved, on: () => on, now: () => 1000, logged: (what, reach) => void logged.push(`${reach} ${what}`) }) }
}

test('a notice the owner must act on is not quiet', () => {
  assert.equal(setup().calm.quiet(ownerLines.smsAuthFailed('401')), false)
})

test('a log notice is quiet, leaves one log line, and is not in the roundup', () => {
  const s = setup()
  assert.equal(s.calm.quiet(ownerNotice('whatsappBack', 'WhatsApp is back')), true)
  assert.deepEqual(s.logged, ['log whatsappBack'])
  assert.equal(s.calm.note(), undefined)
})

test('a roundup notice waits, and one kind is one line however often it came', () => {
  const s = setup()
  s.calm.quiet(ownerLines.githubNeedsPerson('acme/app#7: big', 'https://gh/7'))
  s.calm.quiet(ownerLines.githubNeedsPerson('acme/app#8: big', 'https://gh/8'))
  assert.match(s.calm.note()!.text, /1\. acme\/app#8: big\. \(2 updates\)/)
})

test('with the setting on all, every notice goes out as before', () => {
  assert.equal(setup(false).calm.quiet(ownerNotice('whatsappBack', 'WhatsApp is back')), false)
})

test('a roundup line that could not be saved goes out now, so nothing is lost', () => {
  assert.equal(setup(true, false).calm.quiet(ownerLines.githubNeedsPerson('acme/app#7: big', 'https://gh/7')), false)
})

test('once a roundup is sent, more reads it, and only news that came later is in the next one', () => {
  const s = setup()
  s.calm.keep('job a', 'First.\nfull first')
  const note = s.calm.note()!
  s.calm.keep('job b', 'Second.')
  s.calm.sent(note)
  assert.equal(s.calm.more(1), 'First.\nfull first')
  assert.match(s.calm.note()!.text, /1\. Second\./)
  assert.doesNotMatch(s.calm.note()!.text, /First/)
})

test('a refused probe and a failed GitHub event reach the owner, because nothing repairs them', () => {
  const s = setup()
  for (const text of [ownerNotice('probeRefused', 'Job a1 stopped.'), ownerLines.githubFailed('x'), ownerLines.githubCommentFailed('acme/app/7', 'x')]) assert.equal(s.calm.quiet(text), false, text)
})

test('a full store sends the next news out now and drops nothing', () => {
  const s = setup()
  for (let i = 0; i < 300; i++) assert.equal(s.calm.keep('job a', `n${i}`), true)
  assert.equal(s.calm.keep('job a', 'one more'), false)
  assert.equal(s.calm.note()!.of[0]!.text, 'n0')
})

test('a roundup headline has a private value hidden before it is cut', () => {
  const kept = new Map<string, unknown>(), value = 'one value to keep hidden'
  const calm = calmNotices({ saved: { load: k => kept.get(k), save: (k, v) => void kept.set(k, v) }, on: () => true, now: () => 1000, logged: () => {}, hide: s => s.replaceAll(value, '[secret]') })
  calm.keep('job p1', `${'word '.repeat(26)}${value} and more`)
  const note = calm.note()!
  assert.doesNotMatch(note.text, /one va/)
  calm.sent(note)
  assert.equal(calm.note(), undefined)
})

test('kept news remembers what it is about', () => {
  const s = setup()
  s.calm.keep('job a', 'All 12 checks passed.', 'all_fine')
  assert.deepEqual(s.calm.note()!.of, [{ at: 1000, from: 'job a', text: 'All 12 checks passed.', about: 'all_fine' }])
})

test('the note read again hides a private value in what more reads', () => {
  const kept = new Map<string, unknown>()
  const calm = calmNotices({ hide: s => s.replaceAll('hunter2', '[secret]'), saved: { load: k => kept.get(k), save: (k, v) => void kept.set(k, v) }, on: () => true, now: () => 1000, logged: () => {} })
  calm.keep('job a', 'Deploy failed.\nkey hunter2')
  assert.equal(calm.edited(calm.note()!, { lines: [{ kind: 'needs', items: [1], text: 'Deploy failed.' }] }).shown[0]!.text, 'Deploy failed.\nkey [secret]')
})
