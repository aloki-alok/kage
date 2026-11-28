import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { savedThreadsIn } from '../thread-list.ts'

test('a store that cannot be read gives no threads instead of ending the hub that asked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-threads-'))
  writeFileSync(join(dir, 'not-a-db'), 'plain text')
  assert.deepEqual(savedThreadsIn(join(dir, 'missing.db')), [])
  assert.deepEqual(savedThreadsIn(join(dir, 'not-a-db')), [])
})
