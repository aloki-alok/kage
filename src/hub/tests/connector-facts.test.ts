import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as soon } from 'node:timers/promises'
import { connectorFacts } from '../connector-facts.ts'

test('refreshing the WhatsApp fact shows the session change at once, without waiting for the 30 second refresh', async t => {
  let status = 'SCAN_QR_CODE'
  const server = createServer((req, res) => {
    if (req.url === '/ping') { res.writeHead(200).end('pong'); return }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status }))
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const dir = mkdtempSync(join(tmpdir(), 'kage-facts-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'secrets.json'), '{}', { mode: 0o600 })
  const facts = connectorFacts({ envFile: join(dir, 'env'), waha: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: 'k1' } })
  await facts.refreshWhatsapp()
  assert.equal(facts().whatsapp?.status, 'SCAN_QR_CODE')
  status = 'WORKING'
  await facts.refreshWhatsapp()
  assert.deepEqual([facts().whatsapp?.status, facts().whatsapp?.code], ['WORKING', 200])
})

test('the hub looks at whether the public address is up, and looks again once that is stale', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-facts-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'secrets.json'), '{}', { mode: 0o600 })
  let up = true, now = 0
  const facts = connectorFacts({ envFile: join(dir, 'env'), waha: undefined, now: () => now, tunnelUp: () => up })
  facts()
  await soon()
  assert.equal(facts().tunnelUp, true)
  up = false
  now = 31_000
  facts()
  await soon()
  assert.equal(facts().tunnelUp, false)
})

test('asking whether the public address is up never holds the hub: the answer comes later', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-facts-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'secrets.json'), '{}', { mode: 0o600 })
  let answer: (up: boolean) => void = () => {}
  const facts = connectorFacts({ envFile: join(dir, 'env'), waha: undefined, tunnelUp: () => new Promise<boolean>(done => { answer = done }) })
  assert.equal(facts().tunnelUp, undefined)
  answer(true)
  await soon()
  assert.equal(facts().tunnelUp, true)
})
