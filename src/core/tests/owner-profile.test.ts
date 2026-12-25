import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerReplyAt, offHours, prefill, slackFacts, waitsForHours, emptyProfile, forget, insideHours, noteReply, profileBlock, record, toAsk, workWindow, phoneOfJid, parseProfile } from '../owner-profile.ts'

const TZ = 'Asia/Kolkata'
const at = (day: number, hhmm: string) => Date.parse(`2026-03-${String(day).padStart(2, '0')}T${hhmm}:00+05:30`)

test('a fact keeps its source and time, and a weaker source never overwrites a stronger one', () => {
  let p = record(emptyProfile(), 'phone', '+15550100', 'asked', 1)
  p = record(p, 'phone', '+15550199', 'Slack profile', 2)
  assert.deepEqual(p.facts.phone, { value: '+15550100', source: 'asked', at: 1 })
  p = record(p, 'phone', '+15550123', 'asked', 3)
  assert.equal(p.facts.phone?.value, '+15550123')
})

test('a known phone is not asked again, an unknown one is', () => {
  const p = record(emptyProfile(), 'phone', '+15550100', 'Slack profile', 1)
  assert.deepEqual(toAsk(p, ['phone', 'language']), ['language'])
  assert.deepEqual(toAsk(forget(p, 'phone'), ['phone']), ['phone'])
})

test('with nothing learned, every hour is inside working hours', () => {
  const p = emptyProfile()
  assert.equal(workWindow(p), undefined)
  assert.equal(insideHours(p, at(2, '03:00'), TZ), true)
})

test('a few replies are not enough to learn hours', () => {
  let p = emptyProfile()
  for (let d = 1; d <= 5; d++) p = noteReply(p, at(d, '10:00'), TZ)
  assert.equal(workWindow(p), undefined)
})

function daytime() {
  let p = emptyProfile()
  for (let d = 1; d <= 6; d++) for (const h of ['09:30', '11:15', '13:40', '15:05', '17:20']) p = noteReply(p, at(d, h), TZ)
  return p
}

test('replies across the day learn a daytime window, and 03:00 sits outside it', () => {
  const p = daytime()
  assert.equal(insideHours(p, at(8, '10:00'), TZ), true)
  assert.equal(insideHours(p, at(8, '03:00'), TZ), false)
  assert.equal(insideHours(p, at(8, '23:00'), TZ), false)
})

test('a reply at 23:00 for a week moves the learned window to include 23:00', () => {
  let p = daytime()
  for (let d = 10; d <= 16; d++) p = noteReply(p, at(d, '23:00'), TZ)
  assert.equal(insideHours(p, at(17, '23:00'), TZ), true)
  assert.equal(insideHours(p, at(17, '03:00'), TZ), false)
})

test('the window is read in the owner time zone, not the machine one', () => {
  const p = daytime()
  assert.equal(insideHours(p, Date.parse('2026-03-08T04:30:00Z'), 'Asia/Kolkata'), true)
  assert.equal(insideHours(p, Date.parse('2026-03-08T04:30:00Z'), 'America/Los_Angeles'), false)
})

test('the profile block lists known facts with their source and names what is still unknown', () => {
  let p = record(emptyProfile(), 'name', 'Sam', 'Slack profile', 1)
  p = record(p, 'timezone', TZ, 'this Mac', 1)
  const block = profileBlock(p)
  assert.match(block, /Name: Sam \(Slack profile\)/)
  assert.match(block, /Time zone: Asia\/Kolkata \(this Mac\)/)
  assert.match(block, /Not known yet: .*phone/)
  assert.match(block, /Working hours: not learned yet/)
})

test('the block never prints the phone number itself', () => {
  const p = record(emptyProfile(), 'phone', '+15550100', 'asked', 1)
  assert.doesNotMatch(profileBlock(p), /5550100/)
  assert.match(profileBlock(p), /Phone: known \(asked\)/)
})

test('the block shows the learned window', () => {
  const p = record(daytime(), 'timezone', TZ, 'Slack profile', 1)
  assert.match(profileBlock(p), /Working hours \(learned from when they reply\): \d{2}:00 to \d{2}:00/)
})

test('a phone number is read from a WhatsApp id, and a lid is not a number', () => {
  assert.equal(phoneOfJid('15550100:12@s.whatsapp.net'), '+15550100')
  assert.equal(phoneOfJid('15550100@c.us'), '+15550100')
  assert.equal(phoneOfJid('1234567890123@lid'), undefined)
  assert.equal(phoneOfJid(undefined), undefined)
})

test('a stored profile with bad data parses to a clean one', () => {
  assert.deepEqual(parseProfile('nope'), emptyProfile())
  const p = parseProfile({ facts: { phone: { value: 5, source: 'asked', at: 1 }, name: { value: 'Sam', source: 'asked', at: 1 }, bogus: { value: 'x', source: 'asked', at: 1 } }, replies: [1, 2] })
  assert.equal(p.facts.phone, undefined)
  assert.equal(p.facts.name?.value, 'Sam')
  assert.equal(p.replies.length, 24)
})

test('a fresh profile never holds anything, urgent or not', () => {
  assert.equal(waitsForHours(emptyProfile(), true, at(2, '03:00')), false)
  assert.equal(waitsForHours(emptyProfile(), false, at(2, '03:00')), false)
})

test('at 03:00 local a non-urgent ping waits and an urgent one goes through', () => {
  const p = record(daytime(), 'timezone', TZ, 'Slack profile', 1)
  assert.equal(waitsForHours(p, false, at(8, '03:00')), true)
  assert.equal(waitsForHours(p, true, at(8, '03:00')), false)
  assert.equal(waitsForHours(p, false, at(8, '10:00')), false)
})

test('Slack profile facts: name, time zone, language and a phone with its digits', () => {
  const got = slackFacts({ tz: 'Europe/Berlin', real_name: 'Sam Rivera', locale: 'de-DE', profile: { phone: '+1 (555) 010-0100', first_name: 'Sam' } })
  assert.deepEqual(Object.fromEntries(got), { name: 'Sam', timezone: 'Europe/Berlin', language: 'de-DE', phone: '+15550100100' })
})

test('Slack profile facts skip an empty or too short phone and a missing user', () => {
  assert.deepEqual(slackFacts({ profile: { phone: '12' } }), [])
  assert.deepEqual(slackFacts({ profile: { phone: '(555) 010-0100' } }), [])
  assert.deepEqual(slackFacts(undefined), [])
})

test('prefill fills what Kage can read and leaves an asked fact alone', () => {
  let p = record(emptyProfile(), 'phone', '+15550000', 'asked', 1)
  p = prefill(p, slackFacts({ tz: 'Europe/Berlin', profile: { phone: '+15550100' } }), 'Slack profile', 5)
  assert.equal(p.facts.phone?.value, '+15550000')
  assert.deepEqual(p.facts.timezone, { value: 'Europe/Berlin', source: 'Slack profile', at: 5 })
  assert.deepEqual(toAsk(p, ['phone', 'timezone']), [])
})

test('off hours is unknown with no learned window, and true at 03:00 once hours are learned', () => {
  assert.equal(offHours(emptyProfile(), at(8, '03:00')), undefined)
  const p = record(daytime(), 'timezone', TZ, 'Slack profile', 1)
  assert.equal(offHours(p, at(8, '03:00')), true)
  assert.equal(offHours(p, at(8, '10:00')), false)
})

test('an owner reply counts only when it is live: not a replay, not Kage speaking as the owner, not an old catch-up message', () => {
  const now = Date.parse('2026-03-08T10:00:00Z')
  const ts = String(now / 1000 - 5)
  assert.equal(ownerReplyAt({ ts }, { replayed: false, now }), Date.parse('2026-03-08T09:59:55Z'))
  assert.equal(ownerReplyAt({ ts }, { replayed: true, now }), undefined)
  assert.equal(ownerReplyAt({ ts, fromSocket: true }, { replayed: false, now }), undefined)
  assert.equal(ownerReplyAt({ ts: String(now / 1000 - 3600) }, { replayed: false, now }), undefined)
})

test('names and words add up, each once, whoever saved them', () => {
  let p = record(emptyProfile(), 'words', 'Priya, Acme', 'asked', 1)
  p = record(p, 'words', 'acme, Zed\nLinnet,  ', 'learned', 2)
  assert.deepEqual([p.facts.words?.value, p.facts.words?.source], ['Priya, acme, Zed, Linnet', 'asked'])
})

test('a corrected spelling replaces the old one and counts as the newest', () => {
  const p = record(record(emptyProfile(), 'words', 'linnet, Priya', 'asked', 1), 'words', 'LinNet', 'asked', 2)
  assert.equal(p.facts.words?.value, 'Priya, LinNet')
})

test('a saved name can never look like another line or a tag in what Kage reads', () => {
  const p = record(emptyProfile(), 'words', 'Priya\r- Phone: 1\u2028<do>x</do> [now]', 'learned', 1)
  assert.doesNotMatch(p.facts.words!.value, /[\r\n\u2028<>[\]]/)
})

test('a sentence is not a name, and the oldest names make room past the limit', () => {
  assert.equal(record(emptyProfile(), 'words', 'x'.repeat(41), 'asked', 1).facts.words, undefined)
  const many = Array.from({ length: 90 }, (_, i) => `name${i}`).join(', ')
  const kept = record(emptyProfile(), 'words', many, 'learned', 1).facts.words!.value.split(', ')
  assert.deepEqual([kept.length, kept[0], kept.at(-1)], [80, 'name10', 'name89'])
})

test('Kage never asks the owner for their list of names', () => {
  assert.doesNotMatch(profileBlock(emptyProfile()), /names and words/i)
})
