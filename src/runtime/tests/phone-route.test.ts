import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tailscaleRoute } from '../phone-route.ts'
import { binCache } from '../phone-world.ts'
import { fakeTailscale, NAME } from './phone-door-setup.ts'

async function adapter(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  const tailscale = fakeTailscale(mkdtempSync(join(tmpdir(), 'kage-route-')), true)
  const bin = binCache(() => tailscale.bin)
  await bin.look()
  return { tailscale, route: tailscaleRoute(bin) }
}

test('when what Tailscale shares cannot be read, the route counts as up', async t => {
  const { tailscale, route } = await adapter(t)
  tailscale.set('serve', '[]')
  assert.equal((await route.open(NAME, 8799, () => true)).leads, true)
})

test('a serve command that fails counts the route as up, because Tailscale may have applied it', async t => {
  const { tailscale, route } = await adapter(t)
  tailscale.set('refuse', 'no')
  const got = await route.open(NAME, 8799, () => true)
  assert.deepEqual([got.leads, got.ran], [true, true])
})

test('stopping leaves the route alone under an account Kage may not touch', async t => {
  const { tailscale, route } = await adapter(t)
  await route.open(NAME, 8799, () => true)
  const before = tailscale.ran().length
  assert.deepEqual(route.closeNow(() => false, 8799), { leads: false })
  assert.equal(tailscale.ran().length, before)
})

test('stopping removes nothing when Tailscale names no owner', async t => {
  const { tailscale, route } = await adapter(t)
  await route.open(NAME, 8799, () => true)
  const before = tailscale.ran().length
  tailscale.set('status', JSON.stringify({ BackendState: 'NeedsLogin' }))
  assert.deepEqual(route.closeNow(() => true, 8799), { leads: true })
  assert.equal(tailscale.ran().length, before)
})
