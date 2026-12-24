import type { WebClient } from '@slack/web-api'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerOutbox, startOwnerOutbox } from '../owner-outbox.ts'

function setup() {
  const kept = new Map<string, unknown>(), posted: string[] = [], noted: string[] = [], slack = { network: true, refuses: new Set<string>(), code: 'msg_too_long', hangs: false }
  const open = () => ownerOutbox({
    saved: { load: k => kept.get(k), save: (k, v) => void kept.set(k, v) }, noted: t => { noted.push(t) },
    post: async text => {
      if (slack.hangs) await new Promise(() => {})
      if (!slack.network) throw new Error('fetch failed')
      if (slack.refuses.has(text)) throw Object.assign(new Error('refused'), { data: { error: slack.code } })
      posted.push(text)
    },
  })
  return { open, posted, noted, slack }
}

test('a notice written while the network is down goes out once it is back, in order, also after a restart', async () => {
  const s = setup(), box = s.open()
  s.slack.network = false
  assert.equal(await box.say('Backup failed'), true, 'it is kept, so the caller does not send it again')
  assert.equal(await box.say('Backup is fine'), true)
  await box.flush(); await box.flush()
  assert.deepEqual([s.posted, s.noted], [[], ['Backup failed', 'Backup is fine']])
  s.slack.network = true
  const later = s.open()
  await later.flush(); await later.flush()
  assert.deepEqual([s.posted, s.noted], [['Backup failed', 'Backup is fine'], ['Backup failed', 'Backup is fine']])
})

test('a notice Slack itself refuses is reported as not sent, and one refused later does not block the rest', async () => {
  const s = setup(), box = s.open()
  s.slack.refuses.add('too long')
  assert.equal(await box.say('too long'), false)
  s.slack.network = false
  await box.say('too long'); await box.say('good')
  s.slack.network = true
  await box.flush()
  assert.deepEqual(s.posted, ['good'])
})

test('a full outbox says no instead of dropping a notice it already took', async () => {
  const s = setup(), box = s.open()
  s.slack.network = false
  const taken = []
  for (let i = 0; i < 205; i++) taken.push(await box.say(`n${i}`))
  assert.equal(taken.filter(Boolean).length, 200)
  s.slack.network = true
  await box.flush()
  assert.deepEqual([s.posted.length, s.posted[0]], [200, 'n0'])
})

test('a notice kept while a flush is sending stays for the next one, and nothing is sent twice', async () => {
  const s = setup(), box = s.open()
  s.slack.network = false
  await box.say('one')
  s.slack.network = true
  const flushing = Promise.all([box.flush(), box.flush()])
  s.slack.network = false
  const second = box.say('two')
  s.slack.network = true
  await Promise.all([flushing, second]); await box.flush()
  assert.deepEqual([...s.posted].sort(), ['one', 'two'])
})

test('a notice is saved before Slack answers, so a restart during a slow post does not lose it', async () => {
  const s = setup()
  s.slack.hangs = true
  void s.open().say('Site is down')
  s.slack.hangs = false
  await s.open().flush()
  assert.deepEqual(s.posted, ['Site is down'])
})

test('a fault on the side of Slack keeps the notice', async () => {
  for (const code of ['internal_error', 'service_unavailable', 'ratelimited', 'request_timeout']) {
    const s = setup(), box = s.open()
    s.slack.code = code; s.slack.refuses.add('one')
    assert.equal(await box.say('one'), true, code)
    s.slack.refuses.clear()
    await box.flush()
    assert.deepEqual(s.posted, ['one'], code)
  }
})

test('a new notice does not overtake one that still waits', async () => {
  const s = setup(), box = s.open()
  s.slack.network = false
  await box.say('Site is down')
  s.slack.network = true
  assert.equal(await box.say('Site is back'), true)
  assert.deepEqual(s.posted, ['Site is down', 'Site is back'])
})

test('a notice that went out is not sent again when Kage cannot record it', async () => {
  const posted: string[] = []
  const bot = { chat: { postMessage: async (m: { text: string }) => { posted.push(m.text) } } } as unknown as WebClient
  const say = startOwnerOutbox({ bot, dm: 'D0TEST1', saved: undefined, hub: { sent: () => { throw new Error('database is locked') } } })
  assert.deepEqual([await say('one'), await say('two')], [true, true])
  assert.deepEqual(posted, ['one', 'two'])
})
