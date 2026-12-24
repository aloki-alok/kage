import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withCan } from '../connector-can.ts'

const row = (name: string, state: string) => ({ name, state, step: '' })
const none = { slackApp: false, googleApp: false, githubReady: false, whatsapp: undefined }
const canOf = (rows: ReturnType<typeof row>[], facts: Parameters<typeof withCan>[1]) => Object.fromEntries(withCan(rows, facts).map(r => [r.name, (r as { can?: string }).can]))

test('with nothing set up, no row offers a button', () => {
  const rows = ['slack', 'github', 'google', 'whatsapp', 'voice', 'sms', 'siri', 'browser', 'meeting', 'email'].map(n => row(n, 'unset'))
  assert.deepEqual(Object.values(canOf(rows, none)).filter(Boolean), [])
})

test('Slack and GitHub offer connect while setup can finish, and disconnect once they are on', () => {
  const facts = { ...none, slackApp: true, githubReady: true }
  assert.deepEqual(canOf([row('slack', 'unset'), row('github', 'unset')], facts), { slack: 'connect', github: 'connect' })
  assert.deepEqual(canOf([row('slack', 'on'), row('github', 'on')], facts), { slack: 'disconnect', github: 'disconnect' })
  assert.deepEqual(canOf([row('slack', 'on'), row('github', 'on')], none), { slack: 'disconnect', github: 'disconnect' })
  assert.deepEqual(canOf([row('slack', 'unset'), row('github', 'unset')], { ...none, slackApp: true }), { slack: 'connect', github: undefined })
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
  const facts = { slackApp: true, googleApp: true, githubReady: true, whatsapp: undefined }
  assert.deepEqual(canOf([row('github', 'waiting'), row('google', 'waiting')], facts), { github: 'disconnect', google: 'disconnect' })
  assert.deepEqual(canOf([row('github', 'waiting')], { ...facts, githubInstalls: 0 }), { github: 'install' })
})
