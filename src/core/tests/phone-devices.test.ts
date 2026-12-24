import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phoneDevices, phoneName, type Device } from '../phone-devices.ts'
import { hashOf } from '../phone-secret.ts'

const DAY = 86_400_000
const token = (c: string) => c.repeat(64)
const add = (devices: Device[], c: string, name = 'iPhone', now = 1000) => phoneDevices.add(devices, { id: c.repeat(16), token: token(c), name }, now)
const two = () => add(add([], 'a'), 'b')

test('a phone name comes from a fixed set, never from what the phone sends', () => {
  assert.equal(phoneName('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'), 'iPhone')
  assert.equal(phoneName('Mozilla/5.0 (iPad; CPU OS 26_0)'), 'iPad')
  assert.equal(phoneName('Mozilla/5.0 (Linux; Android 16)'), 'Android phone')
  assert.equal(phoneName('<script>Press Allow</script>'), 'Phone')
  assert.equal(phoneName(undefined), 'Phone')
})

test('a second phone of the same kind gets its own name, and only a hash of each token is kept', () => {
  const devices = two()
  assert.deepEqual(devices.map(d => d.name), ['iPhone', 'iPhone 2'])
  assert.equal(devices[0]!.tokenHash, hashOf(token('a')))
  assert.equal(JSON.stringify(devices).includes(token('a')), false)
  assert.deepEqual(add(devices, 'c').map(d => d.name), ['iPhone', 'iPhone 2', 'iPhone 3'])
})

test('the list shows names and times and never a hash', () => {
  assert.deepEqual(phoneDevices.list(add([], 'a'), 2000), [{ id: 'a'.repeat(16), name: 'iPhone', addedAt: 1000, seenAt: 1000 }])
})

test('a known token is accepted and marks the phone as seen', () => {
  const got = phoneDevices.use(two(), token('b'), 5000)
  assert.equal(got.device?.name, 'iPhone 2')
  assert.deepEqual(got.devices.map(d => d.seenAt), [1000, 5000])
})

test('an unknown, empty, missing or hashed token is refused', () => {
  const devices = two()
  for (const bad of [token('c'), '', undefined, hashOf(token('a')), `${token('a')} `]) assert.equal(phoneDevices.use(devices, bad, 5000).device, undefined, String(bad))
})

test('a removed phone is refused at once, and the other one stays', () => {
  const left = phoneDevices.remove(two(), 'a'.repeat(16))
  assert.equal(phoneDevices.use(left, token('a'), 5000).device, undefined)
  assert.equal(phoneDevices.use(left, token('b'), 5000).device?.name, 'iPhone 2')
})

test('a phone not used for 60 days is gone, one used just inside stays', () => {
  const devices = add([], 'a')
  assert.ok(phoneDevices.use(devices, token('a'), 1000 + 60 * DAY - 1).device)
  const late = phoneDevices.use(devices, token('a'), 1000 + 60 * DAY)
  assert.equal(late.device, undefined)
  assert.deepEqual(late.devices, [])
  assert.deepEqual(phoneDevices.list(devices, 1000 + 60 * DAY), [])
})

test('a clock that goes back never moves last seen backwards', () => {
  const devices = phoneDevices.use(add([], 'a'), token('a'), 9000).devices
  assert.equal(phoneDevices.use(devices, token('a'), 50).devices[0]!.seenAt, 9000)
})

test('rename keeps names unique and plain, and refuses an empty or unknown one', () => {
  const second = 'b'.repeat(16)
  const names = (devices: Device[] | undefined) => devices?.map(d => d.name)
  assert.deepEqual(names(phoneDevices.rename(two(), second, 'iPhone')), ['iPhone', 'iPhone 2'])
  assert.deepEqual(names(phoneDevices.rename(two(), second, '  Work\n\u202ephone ')), ['iPhone', 'Work phone'])
  assert.equal(phoneDevices.rename(two(), second, ' \u0007 '), undefined)
  assert.equal(phoneDevices.rename(two(), second, 'x'.repeat(41)), undefined)
  assert.equal(phoneDevices.rename(two(), 'f'.repeat(16), 'Spare'), undefined)
})

test('what is stored reads back the same', () => {
  const devices = two()
  assert.deepEqual(phoneDevices.parse(JSON.parse(JSON.stringify(phoneDevices.stored(devices)))), { devices })
})

test('a damaged file is refused, never read as a list that lets someone in', () => {
  const good = add([], 'a')[0]!
  const file = (...devices: unknown[]) => ({ version: 1, devices })
  const damaged: unknown[] = [
    undefined, null, '', 'all', [], {}, { devices: [] }, { version: 2, devices: [] }, { version: 1 }, { version: 1, devices: {} },
    { version: 1, devices: [], allowAll: true }, file(null), file({ ...good, tokenHash: '' }), file({ ...good, tokenHash: token('a').toUpperCase() }),
    file({ ...good, id: '../x' }), file({ ...good, name: '' }), file({ ...good, seenAt: '1000' }), file({ ...good, seenAt: -1 }), file({ ...good, extra: 1 }),
    file(good, good), file(good, { ...good, id: 'b'.repeat(16), name: 'Two' }), file(good, { ...good, id: 'b'.repeat(16), tokenHash: hashOf('z') }),
  ]
  for (const bad of damaged) assert.ok('refused' in phoneDevices.parse(bad), JSON.stringify(bad))
})
