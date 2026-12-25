import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dispatcher } from '../../core/sessions.ts'
import type { ToSession } from '../protocol.ts'
import { askSocket } from '../hub-client.ts'
import { tapLog } from '../log.ts'
import { listenForSessions } from '../session-link.ts'

const KEY = 'a1'.repeat(32)

test('asking only whether the hub is up is refused without filling the log, and a wrong key is still logged', async t => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-probe-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} } })
  t.after(() => server.close())
  await new Promise(done => server.listening ? done(undefined) : server.once('listening', done))
  const said: string[] = []
  tapLog(args => said.push(args.join(' ')))

  const probe = await askSocket<{ refused?: string }>(sock, { type: 'board' })
  assert.match(probe.refused ?? '', /owner/)
  assert.deepEqual(said, [])

  await askSocket(sock, { type: 'board', ownerKey: 'wrong' })
  await askSocket(sock, { type: 'health' })
  assert.deepEqual(said, ['socket refused read board', 'socket refused read health'])
})
