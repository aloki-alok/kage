import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelsFor, e164, forgetFact, readSettings, saveSetting, waitingLine } from '../settings.ts'

const answer = {
  type: 'settings',
  owner: { name: 'Alok', phone: '+15550100123', channel: 'slack' },
  kage: { name: 'kage' },
  notifications: false,
  gmailWatch: true,
  claude: { signedIn: true },
  profile: [
    { key: 'name', label: 'Name', value: 'Alok', source: 'Slack profile' },
    { key: 'phone', label: 'Phone', value: '+15550100123', source: 'WhatsApp' },
    { key: 'timezone', label: 'Time zone', value: 'Asia/Kolkata', source: 'Slack profile' },
    { key: 7 },
    null,
  ],
}

test('a settings answer gives the owner, the channel, the shadow name and the learned facts without the name and phone', () => {
  const view = readSettings(answer)
  assert.equal(view.ownerName, 'Alok')
  assert.equal(view.phone, '+15550100123')
  assert.equal(view.channel, 'slack')
  assert.equal(view.kageName, 'kage')
  assert.equal(view.notifications, false)
  assert.equal(view.gmailWatch, true)
  assert.equal(view.signedIn, true)
  assert.deepEqual(view.facts, [{ key: 'timezone', label: 'Time zone', value: 'Asia/Kolkata', source: 'Slack profile' }])
})

test('an owner who never picked a home reads as Slack, the home Kage uses then', () => {
  assert.equal(readSettings({ owner: { name: 'Alok', phone: null, channel: null }, profile: [] }).channel, 'slack')
  assert.equal(readSettings({ owner: { channel: 'app' }, profile: [] }).channel, 'app')
})

test('an owner without a name reads as no name, so the footer can say You', () => {
  assert.equal(readSettings({ owner: { name: null, phone: null, channel: null }, profile: [] }).ownerName, undefined)
  assert.equal(readSettings(null).ownerName, undefined)
  assert.equal(readSettings(null).gmailWatch, false)
  assert.deepEqual(readSettings(null).facts, [])
})

test('a save posts only the changed fields to the settings route, and a refusal shows the hub\'s own words', async () => {
  const real = globalThis.fetch
  const sent: { url: string; body: string }[] = []
  let status = 404, body = '{}'
  globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url, body: String(init.body) }); return new Response(body, { status }) }) as typeof fetch
  try {
    const missing = await saveSetting({ channel: 'app' })
    assert.deepEqual(sent[0], { url: '/api/settings', body: '{"channel":"app"}' })
    assert.match((missing as { why: string }).why, /next update/)
    status = 403; body = JSON.stringify({ refused: 'phone is a number with a country code' })
    const refused = await saveSetting({ phone: '12' })
    assert.deepEqual(refused, { ok: false, why: 'phone is a number with a country code' })
    status = 200; body = '{"ok":true}'
    assert.equal((await saveSetting({ notifications: true })).ok, true)
  } finally { globalThis.fetch = real }
})

test('forgetting a fact asks the profile action to forget that key', async () => {
  const real = globalThis.fetch
  const sent: { url: string; body: string }[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url, body: String(init.body) }); return new Response('{"text":"Forgot Time zone."}', { status: 200 }) }) as typeof fetch
  try {
    assert.equal((await forgetFact('timezone')).ok, true)
    assert.deepEqual(sent, [{ url: '/api/act/profile', body: '{"action":"forget","key":"timezone"}' }])
  } finally { globalThis.fetch = real }
})

test('a phone typed with spaces, brackets and dashes goes to the hub as digits with its plus', () => {
  assert.equal(e164('+1 (555) 010-0123'), '+15550100123')
  assert.equal(e164(' +44 20 7946 0958 '), '+442079460958')
  assert.equal(e164(''), '')
})

test('only a Kage that says it is unused counts as new, so an older answer never restarts setup', () => {
  assert.equal(readSettings({ ...answer, fresh: true }).fresh, true)
  assert.equal(readSettings(answer).fresh, false)
})

const port = { key: 'connectors.sms.port', group: 'sms', kind: 'number', label: 'Local port', fallback: 8791 }
const lean = { key: 'harness.leanSessions', group: 'work', kind: 'switch', label: 'Lighter guest chats', fallback: true }
const folder = { key: 'harness.cwd', group: 'work', kind: 'text', label: 'Work folder' }

test('internal tuning stays out of the app until somebody changed it, and everyday settings always show', () => {
  const shown = (...options: object[]) => readSettings({ options }).options.map(o => o.key)
  assert.deepEqual(shown(port, lean, folder), ['harness.cwd'])
  assert.deepEqual(shown({ ...port, value: 8791 }, { ...lean, value: true }, folder), ['harness.cwd'])
  assert.deepEqual(shown({ ...port, value: 9000 }, { ...lean, value: false }), ['connectors.sms.port', 'harness.leanSessions'])
})

test('questions that go to WhatsApp are not shown as going to Slack', () => {
  assert.equal(readSettings({ owner: { channel: 'whatsapp' } }).channel, 'whatsapp')
})

test('WhatsApp is a place for questions only while it is the saved one', () => {
  assert.deepEqual(channelsFor('whatsapp').map(c => c.value), ['app', 'slack', 'whatsapp'])
  assert.deepEqual(channelsFor('slack').map(c => c.value), ['app', 'slack'])
})

test('a saved change that waits says what it is and when it starts, in one sentence', () => {
  assert.equal(waitingLine(['channel', 'kageName'], 'Kage'), 'Kage starts using the new place for questions and its new name once it finishes its current work.')
  assert.equal(waitingLine(['channel', 'gmailWatch', 'notifications'], 'Kage'), 'Kage starts using the new place for questions, the new mail setting and the new alert setting once it finishes its current work.')
  assert.equal(waitingLine(['Most spent in a day', 'Texts in an hour'], 'Mira'), 'Mira starts using “Most spent in a day” and “Texts in an hour” once it finishes its current work.', 'the hub sends a limit by its name on the screen')
  assert.equal(waitingLine([], 'Kage'), undefined)
})
