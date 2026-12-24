import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { throughRestart } from '../hub-client.ts'

const socket = () => join(mkdtempSync(join(tmpdir(), 'kage-restart-')), 's.sock')

function hub(t: { after: (f: () => void) => void }, sock: string, heard: string[], answers = true) {
  const server: Server = createServer(c => c.on('data', b => { heard.push(String(b).trim()); if (answers) c.end('{"ok":true}\n'); else c.end() }))
  t.after(() => server.close())
  return new Promise<Server>(done => server.listen(sock, () => done(server)))
}

const stop = (server: Server, sock: string) => new Promise<void>(done => server.close(() => { rmSync(sock, { force: true }); done() }))

test('a message sent while the hub restarts waits for it and arrives once', async t => {
  const sock = socket(), heard: string[] = []
  const ask = throughRestart({ waitMs: 5000, pauseMs: 20 })
  const first = await hub(t, sock, heard)
  await ask(sock, { type: 'board' })
  await stop(first, sock)
  const sent = ask(sock, { type: 'tell', text: 'hi' })
  await new Promise(r => setTimeout(r, 100))
  await hub(t, sock, heard)
  assert.deepEqual(await sent, { ok: true })
  assert.deepEqual(heard, ['{"type":"board"}', '{"type":"tell","text":"hi"}'])
})

test('a hub that never answered this bridge is reported down at once', async () => {
  const ask = throughRestart({ waitMs: 60_000, pauseMs: 20 })
  const began = Date.now()
  await assert.rejects(ask(socket(), { type: 'board' }), /down/)
  assert.ok(Date.now() - began < 1000)
})

test('a message the hub took and then dropped is never sent twice', async t => {
  const sock = socket(), heard: string[] = []
  const ask = throughRestart({ waitMs: 5000, pauseMs: 20 })
  const first = await hub(t, sock, heard)
  await ask(sock, { type: 'board' })
  await stop(first, sock)
  await hub(t, sock, heard, false)
  await assert.rejects(ask(sock, { type: 'tell', text: 'once' }), /down/)
  assert.equal(heard.filter(line => line.includes('once')).length, 1)
})

test('a hub that stays away is reported down after the wait', async t => {
  const sock = socket(), heard: string[] = []
  const ask = throughRestart({ waitMs: 200, pauseMs: 20 })
  const first = await hub(t, sock, heard)
  await ask(sock, { type: 'board' })
  await stop(first, sock)
  await assert.rejects(ask(sock, { type: 'board' }), /down/)
})
