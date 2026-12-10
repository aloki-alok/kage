import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerProfile, prefillOwnerProfile } from '../owner-profile.ts'
import { ownerNotice } from '../../core/messages.ts'

const TZ = 'Asia/Kolkata'
const at = (day: number, hhmm: string) => Date.parse(`2026-03-${String(day).padStart(2, '0')}T${hhmm}:00+05:30`)

function setup(start: string) {
  const store = new Map<string, unknown>()
  const sent: string[] = []
  const clock = { t: at(8, start) }
  const saved = { load: (n: string) => store.get(n), save: (n: string, v: unknown) => void store.set(n, v) }
  const mk = () => ownerProfile({ saved, say: async t => { sent.push(t); return true }, now: () => clock.t })
  return { mk, sent, clock }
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
  assert.equal(p.defer('digest ready'), true)
  p.park('digest ready')
  await p.flush()
  assert.deepEqual(t.sent, [])
  t.clock.t = at(8, '10:00')
  await p.flush()
  assert.deepEqual(t.sent, ['digest ready'])
  await p.flush()
  assert.deepEqual(t.sent, ['digest ready'])
})

test('the profile and the parked lines survive a restart', async () => {
  const t = setup('03:00')
  const a = t.mk()
  learnDaytime(a)
  a.park('later')
  const b = t.mk()
  assert.equal(b.defer('x'), true)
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
