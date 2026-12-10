import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connectConnector, connectLabel, connectorNote, connectorSections, readConnectors } from '../connectors.ts'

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
    { name: 'browser', title: 'Browser', state: 'on', failed: 0 },
    { name: 'github', title: 'GitHub', state: 'on', failed: 0, heard: Date.parse('2026-11-29T09:58:00Z') },
    { name: 'jev', title: 'Jev', state: 'on', failed: 0 },
    { name: 'slack', title: 'Slack', state: 'on', failed: 0 },
  ])
})

test('a connectors answer that is not a list reads as no connectors, so the page shows its empty state', () => {
  assert.deepEqual(readConnectors(null, { rows: 'x' }), [])
})

test('each connector says what its Connect button does, and one the app has no word for just says Connect', () => {
  const table: [string, string][] = [['slack', 'Add to Slack'], ['github', 'Set up GitHub'], ['email', 'Sign in with Google'], ['google', 'Open Claude'], ['calendar', 'Open Claude'], ['whatsapp', 'Link with a QR code'], ['voice', 'Connect'], ['jev', 'Connect']]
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

test('connectors group as Accounts, On this Mac and Calls in the design order, and any other one lands in More', () => {
  const view = (name: string) => ({ name, title: name, state: 'on' as const, failed: 0 })
  const sections = connectorSections(['voice', 'jev', 'whatsapp', 'browser', 'slack', 'siri', 'google', 'email'].map(view))
  assert.deepEqual(sections.map(s => [s.title, s.rows.map(r => r.name)]), [['Accounts', ['slack', 'google', 'email', 'whatsapp']], ['On this Mac', ['browser', 'siri']], ['Calls', ['voice']], ['More', ['jev']]])
  assert.equal(connectorNote('slack'), 'Answers where you or your team tag it.')
  assert.equal(connectorNote('jev'), undefined)
})

test('a connector the hub says has trouble shows Having trouble with the hub reason, even when its health row is calm', () => {
  const setup = { rows: [{ name: 'google', state: 'trouble', reason: 'Google no longer accepts the access you gave Kage. Sign in to Google again from the Kage app.', step: 'x' }] }
  assert.deepEqual(readConnectors(setup, { rows: [] }), [{ name: 'google', title: 'Google', state: 'trouble', failed: 0, problem: 'Google no longer accepts the access you gave Kage. Sign in to Google again from the Kage app.' }])
})

test('the Google row opens the Claude connectors page with no hub call, and its own-app path still goes through the hub', async () => {
  const real = globalThis.fetch
  const sent: string[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push(`${url} ${String(init.body)}`); return new Response(JSON.stringify({ url: 'https://example.com/auth' }), { status: 200 }) }) as typeof fetch
  try {
    assert.deepEqual(await connectConnector('google'), { ok: true, url: 'https://claude.ai/settings/connectors' })
    assert.deepEqual(sent, [])
    assert.deepEqual(await connectConnector('google', { own: true }), { ok: true, url: 'https://example.com/auth' })
    assert.deepEqual(sent, ['/api/act/connect {"connector":"google"}'])
  } finally { globalThis.fetch = real }
})

test('Google and Calendar rows carry how they connect and what to do, and other rows carry neither', () => {
  const setup = { rows: [
    { name: 'google', state: 'on', via: 'claude', step: '' },
    { name: 'calendar', state: 'off', step: 'Connect Gmail and Google Calendar in Claude, then come back' },
    { name: 'github', state: 'on', step: '' },
  ] }
  const rows = readConnectors(setup, { rows: [] })
  assert.deepEqual(rows.find(r => r.name === 'google'), { name: 'google', title: 'Google', state: 'on', failed: 0, via: 'claude' })
  assert.deepEqual(rows.find(r => r.name === 'calendar'), { name: 'calendar', title: 'Calendar', state: 'off', failed: 0, hint: 'Connect Gmail and Google Calendar in Claude, then come back' })
  assert.equal('via' in rows.find(r => r.name === 'github')!, false)
})
