import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { googleApi } from '../google-api.ts'
import { fakeGoogle, fakeMessage } from './fake-google.ts'

function setup(refresh = 'r1') {
  const dir = mkdtempSync(join(tmpdir(), 'kage-google-'))
  const envFile = join(dir, 'env')
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ google: { access: 'old', refresh } }), { mode: 0o600 })
  writeFileSync(join(dir, 'oauth-apps.json'), JSON.stringify({ google: { clientId: 'gid', clientSecret: 'gsecret' } }), { mode: 0o600 })
  const g = fakeGoogle()
  const trouble: (string | undefined)[] = []
  const clock = { t: 1_000_000 }
  const api = googleApi({ envFile, fetch: g.fetch, now: () => clock.t, trouble: r => trouble.push(r) })
  return { g, api, trouble, clock, envFile }
}

test('search refreshes the token once, lists mail and returns id, sender, subject, date and snippet', async () => {
  const t = setup()
  t.g.state.messages.push(fakeMessage('a1', { subject: 'Contract', body: 'Please sign the contract' }), fakeMessage('a2', { subject: 'Lunch', body: 'noon?' }))
  const rows = await t.api.search('contract', 5)
  assert.deepEqual(rows.map(r => [r.id, r.from, r.subject]), [['a1', 'Ana <ana@example.test>', 'Contract']])
  assert.equal(t.g.state.refreshes, 1)
  await t.api.search('lunch', 5)
  assert.equal(t.g.state.refreshes, 1)
})

test('the token is refreshed again once it has run out', async () => {
  const t = setup()
  await t.api.search('x', 1)
  t.clock.t += 3_600_000
  await t.api.search('x', 1)
  assert.equal(t.g.state.refreshes, 2)
})

test('read returns one message as plain text with its body capped', async () => {
  const t = setup()
  t.g.state.messages.push(fakeMessage('a1', { body: 'y'.repeat(100) }))
  const r = await t.api.read('a1', 20)
  assert.deepEqual([r.body.length, r.cut, r.mail.id], [20, 100, 'a1'])
})

test('upcoming asks for the next events from now', async () => {
  const t = setup()
  t.g.state.events.push({ summary: 'One', start: { dateTime: '2026-03-02T09:00:00Z' } }, { summary: 'Two', start: { date: '2026-03-03' } })
  assert.deepEqual((await t.api.upcoming(1)).map(e => e.summary), ['One'])
})

test('invalid_grant marks trouble with a plain reason and stops', async () => {
  const t = setup('revoked')
  await assert.rejects(t.api.search('x', 1), /Sign in to Google again/)
  assert.equal(t.trouble.length, 1)
  assert.match(t.trouble[0]!, /Sign in to Google again/)
})

test('a good refresh after trouble clears it', async () => {
  const t = setup()
  await t.api.search('x', 1)
  assert.deepEqual(t.trouble, [undefined])
})

test('a transient failure throws but does not mark trouble', async () => {
  const t = setup()
  const down = (async () => new Response('{}', { status: 503 })) as typeof fetch
  const api = googleApi({ envFile: t.envFile, fetch: down, trouble: r => t.trouble.push(r) })
  await assert.rejects(api.search('x', 1))
  assert.equal(t.trouble.length, 0)
})

test('unread lists inbox mail after a time, oldest first, as full messages', async () => {
  const t = setup()
  t.g.state.messages.push(fakeMessage('n2', { at: 1_700_000_200_000 }), fakeMessage('n1', { at: 1_700_000_100_000 }), fakeMessage('old', { at: 1_600_000_000_000 }), fakeMessage('seen', { at: 1_700_000_300_000, labels: ['INBOX'] }))
  const got = await t.api.unread(1_700_000_000)
  assert.deepEqual(got.map(m => m.id), ['n1', 'n2'])
  assert.match(t.g.state.lastQuery, /in:inbox is:unread after:1700000000/)
})
