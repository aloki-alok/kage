import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withCan } from '../connector-can.ts'

const row = (name: string, state: string) => ({ name, state, step: '' })
const none = { slackApp: false, googleApp: false, whatsapp: undefined }
const canOf = (rows: ReturnType<typeof row>[], facts: Parameters<typeof withCan>[1]) => Object.fromEntries(withCan(rows, facts).map(r => [r.name, (r as { can?: string }).can]))

test('with nothing set up, only GitHub offers a button, so pressing it can say what it still needs', () => {
  const rows = ['slack', 'github', 'google', 'whatsapp', 'voice', 'sms', 'siri', 'browser', 'meeting', 'email'].map(n => row(n, 'unset'))
  assert.deepEqual(Object.entries(canOf(rows, none)).filter(([, can]) => can), [['github', 'connect']])
})

test('Slack offers connect while setup can finish, GitHub always, and both disconnect once they are on', () => {
  const facts = { ...none, slackApp: true }
  assert.deepEqual(canOf([row('slack', 'unset'), row('github', 'unset')], facts), { slack: 'connect', github: 'connect' })
  assert.deepEqual(canOf([row('slack', 'on'), row('github', 'on')], facts), { slack: 'disconnect', github: 'disconnect' })
  assert.deepEqual(canOf([row('slack', 'on'), row('github', 'on')], none), { slack: 'disconnect', github: 'disconnect' })
  assert.deepEqual(canOf([row('slack', 'unset'), row('github', 'unset')], none), { slack: undefined, github: 'connect' })
})

test('Google offers a reconnect only in trouble with a client, and disconnect once on', () => {
  assert.equal(canOf([row('google', 'trouble')], { ...none, googleApp: true }).google, 'connect')
  assert.equal(canOf([row('google', 'on')], none).google, 'disconnect')
  assert.equal(canOf([row('google', 'trouble')], none).google, undefined)
  assert.equal(canOf([row('google', 'unset')], { ...none, googleApp: true }).google, undefined)
})

test('WhatsApp offers Link again only when the bridge answers and its session is not WORKING', () => {
  const wa = (status?: string, reached = true, code = status ? 200 : 404) => ({ ...none, whatsapp: { reached, status, code } })
  assert.equal(canOf([row('whatsapp', 'on')], wa('SCAN_QR_CODE')).whatsapp, 'link')
  assert.equal(canOf([row('whatsapp', 'on')], wa(undefined)).whatsapp, 'link')
  for (const code of [401, 403, 500]) assert.equal(canOf([row('whatsapp', 'on')], wa(undefined, true, code)).whatsapp, undefined, `code ${code}`)
  assert.equal(canOf([row('whatsapp', 'on')], wa('WORKING')).whatsapp, undefined)
  assert.equal(canOf([row('whatsapp', 'on')], wa(undefined, false)).whatsapp, undefined)
  assert.equal(canOf([row('whatsapp', 'unset')], wa('SCAN_QR_CODE')).whatsapp, undefined)
})

test('a connector that waits to start can still be disconnected, and a GitHub app with no installation offers the install', () => {
  const facts = { slackApp: true, googleApp: true, whatsapp: undefined }
  assert.deepEqual(canOf([row('github', 'waiting'), row('google', 'waiting')], facts), { github: 'disconnect', google: 'disconnect' })
  assert.deepEqual(canOf([row('github', 'waiting')], { ...facts, githubInstalls: 0 }), { github: 'install' })
})

test('Chrome can be removed once it is paired, and offers nothing before', () => {
  assert.equal(canOf([row('browser', 'on')], none).browser, 'disconnect')
  assert.equal(canOf([row('browser', 'unset')], none).browser, undefined)
  assert.equal(canOf([row('browser', 'waiting')], none).browser, 'disconnect')
})
