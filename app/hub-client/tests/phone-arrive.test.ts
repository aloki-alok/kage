import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phoneScreen, type PhoneFacts } from '../phone-arrive.ts'

const base: PhoneFacts = { os: 'iphone', online: true, reach: 'ok', onHomeScreen: true, pairing: { kind: 'number', number: '482913' }, alerts: 'unasked' }
const see = (more: Partial<PhoneFacts> = {}) => phoneScreen({ ...base, ...more })

test('in the browser it says how to add Kage to the home screen, in that phone\u2019s words', () => {
  const iphone = see({ onHomeScreen: false })
  assert.equal(iphone.id, 'add')
  assert.equal(iphone.main, undefined)
  assert.match(iphone.steps?.join(' ') ?? '', /Share/)
  assert.match(see({ onHomeScreen: false, os: 'android' }).steps?.join(' ') ?? '', /menu/)
  assert.match(see({ onHomeScreen: false, os: 'other' }).steps?.join(' ') ?? '', /home screen/)
})

test('from the home screen it shows the number to type on the computer', () => {
  assert.equal(see().id, 'number')
  assert.equal(see().number, '482913')
  assert.match(see().title, /computer/)
  assert.equal(see().waiting, true)
})

test('a number that ran out, was tried too often, or belongs to another account each says what to do', () => {
  assert.equal(see({ pairing: { kind: 'expired' } }).main?.do, 'new-number')
  assert.equal(see({ pairing: { kind: 'locked' } }).main?.do, 'new-number')
  assert.equal(see({ pairing: { kind: 'other-account' } }).id, 'other-account')
})

test('once allowed it asks about notifications once, then says all set', () => {
  assert.match(see({ pairing: { kind: 'allowed' } }).lead, /Message previews/)
  assert.equal(see({ pairing: { kind: 'allowed' } }).main?.do, 'allow-alerts')
  assert.equal(see({ pairing: { kind: 'allowed' } }).other?.do, 'skip-alerts')
  for (const alerts of ['on', 'skipped', 'unsupported', 'denied'] as const) assert.equal(see({ pairing: { kind: 'allowed' }, alerts }).id, 'all-set')
  assert.match(see({ pairing: { kind: 'allowed' }, alerts: 'denied' }).lead, /off/)
})

test('a phone already paired gets one screen, whether or not it is on the home screen', () => {
  assert.equal(see({ pairing: { kind: 'allowed' }, alerts: 'on', onHomeScreen: false }).id, 'all-set')
})

test('no internet, computer out of reach and Kage stopped are three different screens that can retry', () => {
  const ids = [see({ online: false, reach: 'unreachable' }), see({ reach: 'unreachable' }), see({ reach: 'stopped' })]
  assert.deepEqual(ids.map(s => s.id), ['offline', 'unreachable', 'stopped'])
  assert.deepEqual(ids.map(s => s.main?.do), ['retry', 'retry', 'retry'])
})

test('the checklist puts Tailscale being off first', () => {
  const screen = see({ reach: 'unreachable' })
  assert.match(screen.steps?.[0] ?? '', /Turn on Tailscale/)
  assert.equal(screen.other?.do, 'get-tailscale')
})

test('a state the page does not know still gives a screen that can retry', () => {
  const odd = JSON.parse('{"kind":"something-new"}')
  assert.equal(see({ pairing: odd }).id, 'unknown')
  assert.equal(see({ pairing: odd }).main?.do, 'retry')
})

test('no phone screen uses words a newcomer would not know', () => {
  const pairings = [base.pairing, { kind: 'none' }, { kind: 'expired' }, { kind: 'locked' }, { kind: 'other-account' }, { kind: 'allowed' }] as const
  const screens = pairings.flatMap(pairing => (['ok', 'unreachable', 'stopped'] as const).flatMap(reach => [true, false].map(onHomeScreen => see({ pairing, reach, onHomeScreen }))))
  assert.doesNotMatch(JSON.stringify(screens), /tailnet|\bvpn\b|certificate|\bnode\b|admin console|\u2014/i)
})

test('phones off says it once: the title says it, the line under it says what to do', () => {
  const screen = phoneScreen({ os: 'iphone', online: true, reach: 'ok', told: { code: 'phones-off', said: 'Phones are off on your computer. Turn them on in Kage there.' }, onHomeScreen: true, pairing: { kind: 'none' }, alerts: 'skipped' });
  assert.equal(screen.title, 'Phones are off');
  assert.equal(screen.lead, 'Turn them on in Kage on your computer.');
});

test('a phone on another account hears it before it is sent to add Kage to the home screen', () => {
  const here = { os: 'iphone', online: true, reach: 'ok', onHomeScreen: false, alerts: 'skipped' } as const;
  assert.equal(phoneScreen({ ...here, pairing: { kind: 'other-account' } }).id, 'other-account');
  assert.equal(phoneScreen({ ...here, pairing: { kind: 'none' } }).id, 'add');
});

test('a phone that is never let in is told what to check', () => {
  const shut = phoneScreen({ os: 'iphone', online: true, reach: 'ok', onHomeScreen: true, alerts: 'skipped', pairing: { kind: 'shut' } });
  assert.match(shut.hint?.text ?? '', /Settings, then Phone/);
  assert.match(shut.hint?.text ?? '', /tag in Tailscale cannot be added/);
});
