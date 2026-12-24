import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanNumber, computerScreen, connectionFrom, type ComputerFacts, type Connection } from '../phone-setup.ts'

const base = { started: true, hasTailscaleOnPhone: false, phoneOnline: false, pairing: { kind: 'none' }, address: 'https://my-computer.example.ts.net:8444' } as const
const facts = (more: Partial<Omit<ComputerFacts, 'way' | 'link'>> = {}, way = 'app', link = 'ready'): ComputerFacts => ({ ...base, ...connectionFrom(way, link), ...more })
const see = (more: Partial<Omit<ComputerFacts, 'way' | 'link'>> = {}, way = 'app', link = 'ready') => computerScreen(facts(more, way, link))
const who = { id: 'w', name: 'iPhone', login: 'sam@example.com' }
const asking = { kind: 'asking' as const, phones: [who], triesLeft: 5, wrong: false }

test('before anything starts it offers to take Kage along, and can be put off', () => {
  const screen = see({ started: false }, 'app', 'missing')
  assert.equal(screen.id, 'intro')
  assert.equal(screen.main?.do, 'start')
  assert.equal(screen.leave, 'later')
  assert.match(screen.lead, /connects your phone to this computer privately/)
})

test('each thing wrong with the computer gives its own screen with one next action', () => {
  const next = (link: string) => see({}, 'app', link).main?.do
  assert.equal(next('missing'), 'download')
  assert.equal(next('off'), 'open-tailscale')
  assert.equal(next('signed-out'), 'sign-in')
  assert.equal(next('signing-in'), 'reopen-sign-in')
  assert.equal(next('needs-approval'), 'open-approval')
  assert.equal(next('https-off'), 'allow-secure')
  assert.equal(next('https-blocked'), 'check')
  assert.equal(next('port-taken'), 'check')
})

test('a sign-in in the browser can be reopened or cancelled', () => {
  assert.equal(see({}, 'app', 'signing-in').other?.do, 'cancel-sign-in')
})

test('the built-in connection never asks to install or open anything', () => {
  assert.deepEqual(connectionFrom('built-in', 'missing'), { way: 'built-in', link: 'unknown' })
  assert.deepEqual(connectionFrom('built-in', 'off'), { way: 'built-in', link: 'unknown' })
  const screen = see({}, 'built-in', 'signed-out')
  assert.equal(screen.main?.do, 'sign-in')
  assert.match(screen.lead, /nothing to install/)
})

test('a state Kage does not know still gives a screen that can check again', () => {
  const screen = see({}, 'app', 'something-new')
  assert.equal(screen.id, 'unknown')
  assert.equal(screen.main?.do, 'check')
  assert.deepEqual(connectionFrom('other', 'ready'), { way: 'app', link: 'unknown' })
})

test('it resumes from facts: the phone gets Tailscale until a new phone appears or the person says it has it', () => {
  assert.equal(see().id, 'get-tailscale')
  assert.equal(see().main?.do, 'skip-get')
  assert.equal(see().code?.address, 'https://tailscale.com/download')
  assert.equal(see({ phoneOnline: true }).id, 'open-kage')
  assert.equal(see({ hasTailscaleOnPhone: true }).code?.address, base.address)
})

test('a phone that asks shows the number box, even when it was never seen online', () => {
  const screen = see({ pairing: asking })
  assert.equal(screen.id, 'type-number')
  assert.equal(screen.main?.do, 'allow')
  assert.deepEqual(screen.number, { phones: [who] })
})

test('a wrong number says how many tries are left, and a closed window offers a new one', () => {
  assert.equal(see({ pairing: { ...asking, wrong: true, triesLeft: 2 } }).number?.problem, 'That number does not match. 2 tries left.')
  assert.equal(see({ pairing: { ...asking, wrong: true, triesLeft: 1 } }).number?.problem, 'That number does not match. 1 try left.')
  assert.equal(see({ pairing: { kind: 'expired' } }).main?.do, 'new-number')
  assert.equal(see({ pairing: { kind: 'locked' } }).main?.do, 'new-number')
})

test('finished parts fold to one line each', () => {
  assert.deepEqual(see({}, 'app', 'off').done, [])
  assert.deepEqual(see().done, ['This computer is connected'])
  assert.deepEqual(see({ phoneOnline: true }).done, ['This computer is connected', 'Your phone has Tailscale'])
})

test('a finished setup is one screen with nothing to skip, even on a fresh visit', () => {
  const screen = see({ started: false, pairing: { kind: 'done', device: 'iPhone' } })
  assert.equal(screen.id, 'connected')
  assert.equal(screen.title, 'Your iPhone is connected')
  assert.equal(screen.leave, undefined)
  assert.deepEqual(screen.done, [])
})

test('a finished setup still says when this computer has dropped off', () => {
  assert.equal(see({ pairing: { kind: 'done', device: 'iPhone' } }, 'app', 'off').id, 'turn-on')
})

test('a screen that waits on the outside world gets a hint later, not at once', () => {
  const hint = see().hint
  assert.equal(hint?.afterMs, 60_000)
  assert.match(hint?.text ?? '', /same account/)
})

test('no screen uses words a newcomer would not know', () => {
  const links = ['missing', 'off', 'signed-out', 'signing-in', 'needs-approval', 'https-off', 'https-blocked', 'port-taken', 'ready', 'x']
  const connections: Connection[] = links.flatMap(link => [connectionFrom('app', link), connectionFrom('built-in', link)])
  const pairings = [base.pairing, asking, { kind: 'expired' }, { kind: 'locked' }, { kind: 'done', device: 'iPhone' }] as const
  const screens = connections.flatMap(c => pairings.flatMap(pairing => [true, false].flatMap(started => [true, false].map(phoneOnline => computerScreen({ ...base, ...c, pairing, started, phoneOnline })))))
  assert.doesNotMatch(JSON.stringify(screens), /tailnet|\bvpn\b|certificate|\bnode\b|admin console|https certificates|\u2014/i)
})

test('the number box keeps six digits only', () => {
  assert.equal(cleanNumber('12 34-5678'), '123456')
  assert.equal(cleanNumber('abc'), '')
})
