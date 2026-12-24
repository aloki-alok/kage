import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseProfileEdit, parseSettingsPatch } from '../app-settings.ts'

test('the first-run save is one patch with a name, a channel, an optional phone and the notification choice', () => {
  assert.deepEqual(parseSettingsPatch({ name: ' Sam ', channel: 'app', phone: '+15550100123', notifications: true }), { name: 'Sam', channel: 'app', phone: '+15550100123', notifications: true })
  assert.deepEqual(parseSettingsPatch({ name: 'Sam', channel: 'slack', notifications: false }), { name: 'Sam', channel: 'slack', notifications: false })
})

test('a patch may change one field, and an empty phone forgets it', () => {
  assert.deepEqual(parseSettingsPatch({ kageName: 'kage-two' }), { kageName: 'kage-two' })
  assert.deepEqual(parseSettingsPatch({ phone: '' }), { phone: '' })
})

test('a patch with an unknown field, a bad value or nothing in it is refused with the reason', () => {
  const bad: [unknown, RegExp][] = [
    [{}, /nothing to save/],
    [null, /nothing to save/],
    [{ name: 'Sam', token: 'x' }, /token is not a setting the app may change/],
    [{ name: '   ' }, /name/],
    [{ name: 'x'.repeat(81) }, /name/],
    [{ channel: 'whatsapp' }, /channel must be app or slack/],
    [{ phone: '5550100' }, /phone/],
    [{ phone: '+1 555 0100' }, /phone/],
    [{ notifications: 'yes' }, /notifications must be true or false/],
    [{ kageName: 'Kage Two' }, /kageName/],
  ]
  for (const [body, why] of bad) assert.match(String(parseSettingsPatch(body)), why, JSON.stringify(body))
})

test('a profile edit sets or forgets one known fact, and nothing else', () => {
  assert.deepEqual(parseProfileEdit({ action: 'set', key: 'phone', value: ' +15550100123 ' }), { action: 'set', key: 'phone', value: '+15550100123' })
  assert.deepEqual(parseProfileEdit({ action: 'forget', key: 'language' }), { action: 'forget', key: 'language' })
  for (const body of [{ action: 'set', key: 'phone' }, { action: 'set', key: 'phone', value: '' }, { action: 'forget', key: 'shoe' }, { action: 'wipe', key: 'name' }, { action: 'set', key: 'phone', value: 'call me' }, null])
    assert.equal(typeof parseProfileEdit(body), 'string', JSON.stringify(body))
})

test('gmailWatch is a setting the app may change, and only as true or false', () => {
  assert.deepEqual(parseSettingsPatch({ gmailWatch: true }), { gmailWatch: true })
  assert.match(String(parseSettingsPatch({ gmailWatch: 'yes' })), /gmailWatch/)
})

test('the app may turn voice on, pick a voice and name its computer, and nothing that could smuggle in an ssh option', () => {
  assert.deepEqual(parseSettingsPatch({ talkOn: false, talkVoice: 'ryan', talkHost: ' me@my-pc ' }), { talkOn: false, talkVoice: 'ryan', talkHost: 'me@my-pc' })
  assert.deepEqual(parseSettingsPatch({ talkHost: '' }), { talkHost: '' })
  for (const talkHost of ['-oProxyCommand=x', 'a b', 'a;b', 'host:/x', 4]) assert.match(String(parseSettingsPatch({ talkHost })), /talkHost/, String(talkHost))
  assert.match(String(parseSettingsPatch({ talkVoice: 'elvis' })), /talkVoice/)
  assert.deepEqual(parseSettingsPatch({ talkLanguage: 'hi_IN' }), { talkLanguage: 'hi_IN' })
  assert.deepEqual(parseSettingsPatch({ talkLanguage: '' }), { talkLanguage: '' })
  assert.match(String(parseSettingsPatch({ talkLanguage: 'Klingon please' })), /talkLanguage/)
})
