import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canConnect, connectConnector, connectLabel, connectorNote, connectorSections, readConnectors, stateWord } from '../connectors.ts'

test('each connector shows one state from its setup and its health, and never carries a terminal command', () => {
  const setup = { rows: [
    { name: 'github', state: 'on', step: '' },
    { name: 'sms', state: 'off', step: 'run kage connector on sms to turn it back on' },
    { name: 'email', state: 'unset', missing: ['connectors.email.address'], step: 'needs connectors.email.address: run kage connector on email in a terminal to be asked' },
    { name: 'meeting', state: 'on', step: '' },
    { name: 'whatsapp', state: 'on', step: '' },
    { name: 'browser', state: 'on', step: '' },
  ] }
  const health = { rows: [
    { name: 'github', on: true, bridgeDown: false, lastHeardAt: '2026-11-29T09:58:00Z', failedLastHour: 0, lastFailure: null },
    { name: 'meetings', on: true, bridgeDown: false, lastHeardAt: null, failedLastHour: 2, lastFailure: 'token expired' },
    { name: 'whatsapp', on: true, bridgeDown: true, lastHeardAt: null, failedLastHour: 0, lastFailure: null },
    { name: 'slack', on: true, transport: 'socket', bridgeDown: false, lastHeardAt: null, failedLastHour: 0, lastFailure: null },
    { name: 'jev', on: true, callsToday: 0, failedToday: 0 },
    { name: 7 },
  ] }
  assert.deepEqual(readConnectors(setup, health), [
    { name: 'meeting', title: 'Meetings', state: 'trouble', failed: 2, problem: 'token expired' },
    { name: 'whatsapp', title: 'WhatsApp', state: 'trouble', failed: 0, problem: 'Its bridge is not answering' },
    { name: 'sms', title: 'SMS', state: 'off', failed: 0 },
    { name: 'email', title: 'Email', state: 'unset', failed: 0 },
    { name: 'browser', title: 'Chrome', state: 'on', failed: 0 },
    { name: 'github', title: 'GitHub', state: 'on', failed: 0, heard: Date.parse('2026-11-29T09:58:00Z') },
    { name: 'jev', title: 'Jev', state: 'on', failed: 0 },
    { name: 'slack', title: 'Slack', state: 'on', failed: 0 },
  ])
})

test('a connectors answer that is not a list reads as no connectors, so the page shows its empty state', () => {
  assert.deepEqual(readConnectors(null, { rows: 'x' }), [])
})

test('each connector says what its Connect button does, and one the app has no word for just says Connect', () => {
  const table: [string, string][] = [['slack', 'Add to Slack'], ['github', 'Set up GitHub'], ['email', 'Sign in with Google'], ['google', 'Sign in with Google'], ['calendar', 'Sign in with Google'], ['whatsapp', 'Link with a QR code'], ['voice', 'Connect'], ['jev', 'Connect']]
  assert.deepEqual(table.map(([name]) => connectLabel(name)), table.map(([, label]) => label))
})

test('connect sends the bridge action and hands back the address to open, and a 404 says saving arrives later', async () => {
  const real = globalThis.fetch
  const sent: { url: string; body: string }[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url, body: String(init.body) }); return new Response(JSON.stringify({ url: 'https://example.com/auth' }), { status: 200 }) }) as typeof fetch
  try {
    assert.deepEqual(await connectConnector('slack'), { ok: true, url: 'https://example.com/auth' })
    assert.deepEqual(sent, [{ url: '/api/act/connect', body: '{"connector":"slack"}' }])
    globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch
    const missing = await connectConnector('slack')
    assert.equal(missing.ok, false)
    assert.match((missing as { why: string }).why, /next update/)
  } finally { globalThis.fetch = real }
})

test('connectors split into where people reach kage and what kage can use, and any other one lands in More', () => {
  const view = (name: string) => ({ name, title: name, state: 'on' as const, failed: 0 })
  const sections = connectorSections(['voice', 'jev', 'whatsapp', 'browser', 'slack', 'siri', 'google', 'email', 'sms', 'github', 'mac'].map(view))
  assert.deepEqual(sections.map(s => [s.title, s.rows.map(r => r.name)]), [
    ['Where people reach kage', ['slack', 'whatsapp', 'voice', 'sms', 'siri']],
    ['What kage can use', ['google', 'github', 'browser', 'mac']],
    ['More', ['jev']],
  ])
})

test('a way people reach kage says whether messages arrive and where kage answers, and a tool says what kage may do with it', () => {
  assert.equal(connectorNote('slack', 'on'), 'Messages arrive. kage answers in the same thread.')
  assert.equal(connectorNote('sms', 'unset'), 'Messages do not arrive yet. kage will answer by text.')
  assert.equal(connectorNote('voice', 'off'), 'Calls do not arrive. kage would answer out loud.')
  assert.equal(connectorNote('google', 'on'), 'Reads mail and calendar. Never sends.')
  assert.equal(connectorNote('browser', 'on'), 'Reads the pages you allow. Every click needs your yes.')
  assert.equal(connectorNote('jev', 'on'), undefined)
})

test('a tool that is on says Signed in or Allowed, and a way people reach kage keeps On', () => {
  assert.deepEqual([['google', 'on'], ['browser', 'on'], ['slack', 'on'], ['google', 'trouble']].map(([n, s]) => stateWord(n!, s as 'on' | 'trouble', s === 'on' ? 'On' : 'Having trouble')), ['Signed in', 'Allowed', 'On', 'Having trouble'])
})

test('names read the way the design says them', () => {
  const setup = { rows: ['browser', 'voice', 'mac', 'google'].map(name => ({ name, state: 'on' })) }
  assert.deepEqual(readConnectors(setup, { rows: [] }).map(c => [c.name, c.title]).sort(), [['browser', 'Chrome'], ['google', 'Google'], ['mac', 'Screen'], ['voice', 'Voice calls']])
})

test('a connector the hub says has trouble shows Having trouble with the hub reason, even when its health row is calm', () => {
  const setup = { rows: [{ name: 'google', state: 'trouble', reason: 'Google no longer accepts the access you gave Kage. Sign in to Google again from the Kage app.', step: 'x' }] }
  assert.deepEqual(readConnectors(setup, { rows: [] }), [{ name: 'google', title: 'Google', state: 'trouble', failed: 0, problem: 'Google no longer accepts the access you gave Kage. Sign in to Google again from the Kage app.' }])
})

test('Google has no Connect button until it is on, and says it is coming soon in its note and its state', () => {
  const SOON = "Coming soon. Gmail and Calendar arrive with Kage's own Google sign-in"
  for (const state of ['off', 'unset'] as const) {
    assert.equal(canConnect('google', state), false)
    assert.equal(connectorNote('google', state), SOON)
    assert.equal(stateWord('google', state, 'Not set up'), 'Coming soon')
  }
  assert.equal(connectorNote('google', 'on'), 'Reads mail and calendar. Never sends.')
  assert.equal(canConnect('google', 'trouble'), true)
  assert.deepEqual((['slack', 'sms'] as const).flatMap(n => (['off', 'unset', 'on'] as const).map(s => canConnect(n, s))), [true, true, false, true, true, false])
})
