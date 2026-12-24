import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hubUpdates } from '../updates.ts'
import { openLedgers } from '../../runtime/ledger.ts'

test('when Slack can connect again, the hub restarts at a quiet moment and not before', t => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-back-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const exits: unknown[] = []
  t.mock.method(process, 'exit', ((code: number) => { exits.push(code) }) as never)
  let quiet = false
  const updates = hubUpdates({ code: dir, dir, ledgers: openLedgers(dir), quiet: () => quiet, notify: async () => true })
  updates.restartToConnect()
  updates.restartWanted(false)
  updates.selfUpdate(1)
  assert.deepEqual(exits, [], 'work is running')
  quiet = true
  updates.selfUpdate(2)
  assert.deepEqual(exits, [75])
})

test('a restart that waits for a quiet moment says once what it waits for', t => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-wait-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  t.mock.method(process, 'exit', ((_: number) => {}) as never)
  const lines: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.join(' ')) })
  const updates = hubUpdates({ code: dir, dir, ledgers: openLedgers(dir), quiet: () => false, waitsFor: () => 'main chat just active', notify: async () => true })
  updates.selfUpdate(1)
  assert.equal(lines.length, 0, 'nothing wants a restart')
  updates.restartWanted(true)
  updates.selfUpdate(2)
  updates.selfUpdate(3)
  assert.deepEqual(lines.filter(l => l.includes('main chat just active')).length, 1)
})
