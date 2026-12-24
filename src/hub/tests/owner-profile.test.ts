import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerLine, ownerProfile, prefillOwnerProfile } from '../owner-profile.ts'
import { ownerLines, ownerNotice } from '../../core/messages.ts'

const TZ = 'Asia/Kolkata'
const at = (day: number, hhmm: string) => Date.parse(`2026-03-${String(day).padStart(2, '0')}T${hhmm}:00+05:30`)

const held = (a: string) => ownerLines.githubOverCap(1, a)

function setup(start: string) {
  const store = new Map<string, unknown>()
  const sent: string[] = []
  const clock = { t: at(8, start) }
  const ok = { slack: true }
  const saved = { load: (n: string) => store.get(n), save: (n: string, v: unknown) => void store.set(n, v) }
  const send = async (t: string) => { if (ok.slack) sent.push(t); return ok.slack }
  const mk = () => ownerProfile({ saved, say: send, now: () => clock.t })
  const line = (p: ReturnType<typeof mk>) => ownerLine(p, { pick: () => undefined, slack: send })
  return { mk, sent, clock, ok, store, line }
}

function learnDaytime(p: ReturnType<typeof setup>['mk'] extends () => infer R ? R : never) {
  p.set('timezone', TZ, 'Slack profile')
  for (let d = 1; d <= 6; d++) for (const h of ['09:30', '11:15', '13:40', '15:05', '17:20']) p.spoke(at(d, h))
}

test('a fresh profile holds nothing, including at 03:00, so a P0 line and a notice both go out', () => {
  const t = setup('03:00')
  const p = t.mk()
  assert.equal(p.defer(ownerNotice('startFailed', 'p0 line')), false)
  assert.equal(p.defer('plain notice'), false)
})

test('after learning daytime hours, a notice at 03:00 waits, an incident does not, and the notice is sent when the morning comes', async () => {
  const t = setup('03:00')
  const p = t.mk()
  learnDaytime(p)
  assert.equal(p.defer(ownerNotice('startFailed', 'prod down')), false)
  const note = held('one')
  assert.equal(p.defer(note), true)
  await p.park(note)
  await p.flush()
  assert.deepEqual(t.sent, [])
  t.clock.t = at(8, '10:00')
  await p.flush()
  assert.deepEqual(t.sent, [note])
  await p.flush()
  assert.deepEqual(t.sent, [note])
})

test('the profile and the parked lines survive a restart', async () => {
  const t = setup('03:00')
  const a = t.mk()
  learnDaytime(a)
  await a.park('later')
  const b = t.mk()
  assert.equal(b.defer(held('x')), true)
  t.clock.t = at(8, '10:00')
  await b.flush()
  assert.deepEqual(t.sent, ['later'])
})

test('start-up prefill reads the Slack profile, keeps an asked phone, and never asks for what it found', async () => {
  const t = setup('10:00')
  const p = t.mk()
  p.set('phone', '+15550000', 'asked')
  const user = { users: { info: async () => ({ user: { tz: 'Europe/Berlin', real_name: 'Sam Rivera', profile: { phone: '+15550100' } } }) } }
  await prefillOwnerProfile(p, { user: user as never, ownerId: 'U1' })
  assert.equal(p.get().facts.phone?.value, '+15550000')
  assert.deepEqual(p.get().facts.timezone?.source, 'Slack profile')
  assert.equal(p.get().facts.name?.value, 'Sam')
})

test('start-up prefill survives a Slack read that fails and keeps the Mac time zone', async () => {
  const t = setup('10:00')
  const p = t.mk()
  const user = { users: { info: async () => { throw new Error('missing_scope') } } }
  await prefillOwnerProfile(p, { user: user as never, ownerId: 'U1' })
  assert.equal(p.get().facts.timezone?.source, 'this Mac')
})

test('only a registered notice or result may park: a raw string at 03:00 reaches the owner at once', async () => {
  const t = setup('03:00')
  const p = t.mk()
  learnDaytime(p)
  assert.equal(p.defer('job alert: the check failed'), false)
  assert.equal(p.defer(ownerLines.afkReplied('low', 'Ana', '#ops', 'note', 'reply')), true)
  assert.equal(p.defer(ownerLines.githubOverCap(5, 'x')), true)
  for (const line of [ownerLines.afkHeld('Ana', '#ops', 'why', 'r'), ownerLines.emailHeld(['a@x.test'], 'why', 'body'), ownerLines.whatsappHeld('555', 'why', 'text')]) assert.equal(p.defer(line), false)
  assert.equal(p.defer(ownerLines.afkReplied('high', 'Ana', '#ops', 'note', 'reply')), false)
  assert.equal(p.defer(ownerLines.afkReplied('p0', 'Ana', '#ops', 'note', 'reply')), false)
  assert.equal(p.defer(ownerLines.settingsUnplaced('a.b')), false)
})

test('through the owner channel: a raw line is sent at 03:00, a notice parks, and the morning sends it', async () => {
  const t = setup('03:00')
  const p = t.mk()
  learnDaytime(p)
  const owner = t.line(p)
  assert.equal(await owner.say('raw alert'), true)
  const note = held('r')
  assert.equal(await owner.say(note), true)
  assert.deepEqual(t.sent, ['raw alert'])
  t.clock.t = at(8, '10:00')
  await p.flush()
  assert.deepEqual(t.sent, ['raw alert', note])
})

test('a send that fails keeps the line parked, and each sent line is saved as gone before the next', async () => {
  const t = setup('03:00')
  const p = t.mk()
  learnDaytime(p)
  const [a, b] = [held('a'), held('b')]
  await p.park(a)
  await p.park(b)
  t.clock.t = at(8, '10:00')
  t.ok.slack = false
  await p.flush()
  assert.deepEqual(t.store.get('owner-held'), [a, b])
  t.ok.slack = true
  await p.flush()
  assert.deepEqual(t.sent, [a, b])
  assert.deepEqual(t.store.get('owner-held'), [])
})

test('past the cap the oldest line is sent, never dropped', async () => {
  const t = setup('03:00')
  const p = t.mk()
  learnDaytime(p)
  for (let i = 0; i < 52; i++) await p.park(held(String(i)))
  assert.deepEqual(t.sent, [held('0'), held('1')])
  assert.equal((t.store.get('owner-held') as string[]).length, 50)
})

test('a line parked while a flush waits on a slow send is kept, and only the sent line leaves', async () => {
  const t = setup('03:00')
  const gates: (() => void)[] = []
  const slow = ownerProfile({ saved: { load: (n: string) => t.store.get(n), save: (n: string, v: unknown) => void t.store.set(n, JSON.parse(JSON.stringify(v))) }, say: async x => { t.sent.push(x); await new Promise<void>(r => gates.push(r)); return true }, now: () => t.clock.t })
  learnDaytime(slow)
  const [a, b, fresh] = [ownerLines.githubOverCap(1, 'a'), ownerLines.githubOverCap(2, 'b'), ownerLines.githubOverCap(3, 'c')]
  await slow.park(a)
  await slow.park(b)
  t.clock.t = at(8, '10:00')
  const flush = slow.flush()
  await new Promise(r => setTimeout(r, 5))
  await slow.park(fresh)
  gates.shift()!()
  await new Promise(r => setTimeout(r, 5))
  gates.shift()!()
  await new Promise(r => setTimeout(r, 5))
  gates.shift()?.()
  await flush
  assert.deepEqual(t.sent, [a, b, fresh])
  assert.deepEqual(t.store.get('owner-held'), [])
})
