import { test, mock, after } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { startAfk } from '../afk.ts'
import type { SlackMessage } from '../../../core/slack-message.ts'
import { MAX_REPLIES, type Status } from '../../../core/afk.ts'

const ids = { owner: 'UOWN', bot: 'UBOT', botDm: 'DBOT', name: 'kage', team: 'TTEST' }
const PRIOR: Status = { status_text: 'lunch', status_emoji: ':pizza:' }
const ping = (o: Partial<SlackMessage> = {}) => ({ type: 'message', channel: 'CTEST2', ts: '9.1', user: 'UMATE', client_msg_id: 'x', text: '<@UOWN> prod is down', ...o }) as SlackMessage
const dir = mkdtempSync(join(tmpdir(), 'kage-afk-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)) }

function stand(urgency: 'p0' | 'high' | 'normal' | 'low', extra: { inside?: true; handOff?: (m: SlackMessage, brief: string) => Promise<boolean> } = {}) {
  const sets: Status[] = [], told: string[] = [], calls: string[] = [], judged: string[] = [], posts: string[] = []
  let profile: Status = PRIOR
  let kept: unknown
  const user = {
    users: {
      info: async () => ({ user: { tz: 'UTC', ...extra.inside && { team_id: 'TTEST' } } }),
      profile: { set: async (a: { profile: string }) => { profile = JSON.parse(a.profile); sets.push(profile) }, get: async () => ({ profile }) },
    },
    conversations: { info: async () => ({ channel: { name: 'test' } }) },
    chat: { getPermalink: async () => ({ permalink: '' }), postMessage: async (a: { text: string }) => { posts.push(a.text); return { ts: '9.9' } } },
  }
  const afk = startAfk({
    dir, title: 'Kage', ownerName: 'Ryu', ids, bot: user as never, user: user as never,
    memory: dir, model: 'test', saved: { load: () => kept, save: (_: string, v: unknown) => { kept = v } } as never,
    notify: async text => { told.push(text); return true },
    contextOf: async () => '', placeOf: async () => '#test', nameOf: async () => 'Sam',
    call: async reason => { calls.push(reason); return '' },
    jev: async o => { judged.push(o.from); return { urgency, waits: true, lookup: false } },
    ...extra.handOff && { handOff: extra.handOff },
  })
  return { afk, sets, told, calls, judged, posts }
}

test('AFK sets a status that names the stand-in, and back restores the status the owner had', async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 9) })
  try {
    const s = stand('low')
    assert.match(await s.afk.command({ kind: 'afk', minutes: 60, note: 'offsite' }), /^AFK on until 10:00 am\./)
    assert.equal(s.sets[0]!.status_text, 'Away until 10:00 am. Kage is covering')
    assert.equal(s.sets[0]!.status_emoji, ':ninja:')
    assert.equal(await s.afk.command({ kind: 'back' }), 'Welcome back. Nobody pinged you while you were away.')
    assert.deepEqual(s.sets.at(-1), { ...PRIOR, status_expiration: 0 })
  } finally { mock.timers.reset() }
})

test('a P0 from outside the team phones the owner once per thread and posts nothing there', async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 9) })
  try {
    const s = stand('p0')
    await s.afk.command({ kind: 'afk', minutes: 60, note: '' })
    s.afk.heard(ping())
    await settle()
    s.afk.heard(ping({ ts: '9.2', thread_ts: '9.1', text: '<@UOWN> still down' }))
    await settle()
    assert.deepEqual(s.calls, ['Sam in #test: Sam: <@UOWN> prod is down'])
    assert.deepEqual(s.posts, [])
    assert.equal(s.told.length, 1)
    assert.match(s.told[0]!, /^:rotating_light: P0 from Sam in #test: Sam: <@UOWN> prod is down/)
    assert.match(await s.afk.command({ kind: 'back' }), /Waiting on you \(1\)\*\n• :rotating_light: Sam in #test: Sam: <@UOWN> still down/)
  } finally { mock.timers.reset() }
})

test("the owner's own message in a thread mutes it, so the stand-in judges nothing there after", async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 9) })
  try {
    const s = stand('low')
    await s.afk.command({ kind: 'afk', minutes: 60, note: '' })
    s.afk.heard(ping({ ts: '9.2', thread_ts: '9.1', user: 'UOWN', text: 'on it' }))
    s.afk.heard(ping({ ts: '9.3', thread_ts: '9.1' }))
    await settle()
    assert.deepEqual(s.judged, [])
  } finally { mock.timers.reset() }
})

test('when the time runs out, AFK ends by itself and the owner gets the summary', async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 9) })
  try {
    const s = stand('low')
    await s.afk.command({ kind: 'afk', minutes: 1, note: '' })
    mock.timers.tick(90_000)
    await settle()
    assert.deepEqual(s.told, ['Welcome back. Nobody pinged you while you were away.'])
    assert.deepEqual(s.sets.at(-1), { ...PRIOR, status_expiration: 0 })
  } finally { mock.timers.reset() }
})

test("while away, a teammate's question starts a real Kage session with the away brief, and no template is posted", async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 9) })
  try {
    const handed: [string, string][] = []
    const s = stand('normal', { inside: true, handOff: async (m, brief) => { handed.push([m.ts, brief]); return true } })
    await s.afk.command({ kind: 'afk', minutes: 60, note: '' })
    s.afk.heard(ping({ text: '<@UOWN> what port does the demo server use?' }))
    await settle()
    assert.equal(handed.length, 1)
    assert.equal(handed[0]![0], '9.1')
    assert.match(handed[0]![1], /Ryu is away until 10:00 am/)
    assert.match(handed[0]![1], /Never promise a price, a date, a deploy or a decision/)
    assert.match(handed[0]![1], /waiting_on "owner", and draft/)
    assert.deepEqual(s.posts, [])
  } finally { mock.timers.reset() }
})

test('while away, a low message starts no session, and a message no session takes gets no template post', async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 9) })
  try {
    for (const [urgency, taken] of [['low', true], ['high', false]] as const) {
      const handed: string[] = []
      const s = stand(urgency, { inside: true, handOff: async m => { handed.push(m.ts); return taken } })
      await s.afk.command({ kind: 'afk', minutes: 60, note: '' })
      s.afk.heard(ping({ text: '<@UOWN> can you look at this today?' }))
      await settle()
      assert.equal(handed.length, urgency === 'low' ? 0 : 1, urgency)
      assert.deepEqual(s.posts, [], urgency)
    }
  } finally { mock.timers.reset() }
})

test('one thread starts at most MAX_REPLIES sessions while the owner is away', async () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.UTC(2026, 0, 5, 9) })
  try {
    const handed: string[] = []
    const s = stand('normal', { inside: true, handOff: async m => { handed.push(m.ts); return true } })
    await s.afk.command({ kind: 'afk', minutes: 60, note: '' })
    for (let i = 0; i < MAX_REPLIES + 3; i++) {
      s.afk.heard(ping({ ts: `9.${i + 2}`, thread_ts: '9.1', text: `<@UOWN> one more thing ${i}` }))
      await settle()
    }
    assert.equal(handed.length, MAX_REPLIES)
  } finally { mock.timers.reset() }
})
