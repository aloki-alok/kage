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
