import { test } from 'node:test'
import assert from 'node:assert/strict'
import { world } from './phone-door-setup.ts'

test('a computer with no Tailscale says so in the view, also after the page is opened again', async t => {
  t.mock.method(console, 'error', () => {})
  const w = await world(t, { noApp: true })
  assert.equal((await w.owner('on')).body.reason, 'no-tailscale-app')
  assert.equal((await w.owner('look')).body.reason, 'no-tailscale-app')
})

test('a computer with Tailscale is never told to install it', async t => {
  t.mock.method(console, 'error', () => {})
  const w = await world(t)
  assert.equal((await w.on()).body.reason, undefined)
})

test('the view says what Tailscale itself waits for, and stops saying it once Tailscale runs', async t => {
  t.mock.method(console, 'error', () => {})
  const w = await world(t)
  const says = async (status: string) => { w.tailscale.set('status', status); return (await w.owner('on')).body.tailscale }
  assert.equal(await says('{"BackendState":"Stopped"}'), 'off')
  assert.equal(await says('{"BackendState":"NeedsLogin"}'), 'signed-out')
  assert.equal(await says('{"BackendState":"NeedsMachineAuth"}'), 'needs-approval')
  assert.equal(await says('{"BackendState":"Starting"}'), undefined)
  assert.equal(await says('{}'), 'unknown')
  w.tailscale.signInAs('owner@example.com', 'box.tail1.ts.net')
  const now = (await w.owner('on')).body
  assert.deepEqual([now.tailscale, now.problem], [undefined, undefined])
})
