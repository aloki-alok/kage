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
