import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forgetFact, readSettings, saveSetting } from '../settings.ts'

test('a settings answer gives the profile, the facts and the Claude Code options, and a row of the wrong shape is dropped', () => {
  const view = readSettings({ owner: { channel: 'slack', name: 'Alok', phone: '+1 555 010 0000', phoneFrom: 'Slack' }, facts: [{ id: 'tz', label: 'Time zone', value: 'India, UTC+5:30', source: 'From this Mac' }, { id: 7 }, null], model: 'sonnet', sessions: 3 })
  assert.equal(view.profile.name, 'Alok')
  assert.equal(view.channel, 'slack')
  assert.equal(view.profile.phoneFrom, 'Slack')
  assert.deepEqual(view.facts, [{ id: 'tz', label: 'Time zone', value: 'India, UTC+5:30', source: 'From this Mac' }])
  assert.equal(view.model, 'sonnet')
  assert.equal(view.sessions, 3)
})

test('an answer that is not an object reads as empty settings with no facts', () => {
  const view = readSettings(null)
  assert.deepEqual(view.facts, [])
  assert.equal(view.profile.phone, '')
})

test('a save posts the one changed field, and a hub without the route says saving arrives later', async () => {
  const real = globalThis.fetch
  const sent: string[] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => { sent.push(String(init.body)); return new Response('{}', { status: 404 }) }) as typeof fetch
  try {
    const got = await saveSetting({ sessions: 4 })
    assert.deepEqual(sent, ['{"sessions":4}'])
    assert.equal(got.ok, false)
    assert.match((got as { why: string }).why, /next update/)
    const gone = await forgetFact('tz')
    assert.equal(gone.ok, false)
  } finally { globalThis.fetch = real }
})
