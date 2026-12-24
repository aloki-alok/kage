import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { askSocket } from '../hub-client.ts'

test('a hub that hangs up without answering, as on a restart, fails the ask instead of leaving it waiting forever', async () => {
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-ask-')), 'hub.sock')
  const hub = createServer(conn => conn.end())
  await new Promise<void>(ready => hub.listen(sock, ready))
  try {
    const waited = new Promise<string>(done => setTimeout(() => done('still waiting'), 2_000))
    const asked = askSocket(sock, { type: 'threads' }, 10_000).then(() => 'answered', (e: Error) => e.message)
    assert.equal(await Promise.race([asked, waited]), 'down')
  } finally {
    hub.close()
  }
})
