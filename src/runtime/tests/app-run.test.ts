import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appRunner } from '../app-run.ts'
import { KEY, call, setup } from './app-bridge-setup.ts'

function script(body: string) {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-run-')), 'kage')
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}

test('a run gives the words of its command, without color codes, and says whether it worked', async () => {
  const run = appRunner({ command: script(`printf '\\033[32m%s\\033[0m\\n\\n' "$*"; [ "$1" != update ]`), env: process.env })
  assert.deepEqual(await run('tunnel'), { ok: true, lines: ['tunnel on'] })
  assert.deepEqual(await run('update'), { ok: false, lines: ['update'] })
})

test('a second press while one runs does not start another', async () => {
  const run = appRunner({ command: script('sleep 0.3; echo done'), env: process.env })
  const first = run('start'), second = await run('restart')
  assert.deepEqual(second, { ok: false, lines: ['Kage is still busy with the last one. Try again in a moment.'] })
  assert.deepEqual(await first, { ok: true, lines: ['done'] })
  assert.equal((await run('restart')).ok, true)
})

test('a command that hangs is stopped with everything it started, and says so', async () => {
  const mark = join(mkdtempSync(join(tmpdir(), 'kage-run-')), 'still-running')
  const run = appRunner({ command: script(`sh -c 'sleep 0.6; touch ${mark}'\necho after`), env: process.env, mostMs: 200 })
  const got = await run('check')
  assert.equal(got.ok, false)
  assert.match(got.lines.at(-1) ?? '', /too long/)
  await new Promise(r => setTimeout(r, 700))
  assert.equal(existsSync(mark), false)
  assert.match((await run('restart')).lines.at(-1) ?? '', /still working, so it did not restart/)
})

test('only the signed-in app itself may run a command, and only one on the list', async t => {
  const ran: string[] = []
  const { port, signIn } = await setup(t, undefined, undefined, async name => { ran.push(name); return { ok: true, lines: [KEY] } })
  const cookie = await signIn(), origin = `http://127.0.0.1:${port}`
  assert.equal((await call(port, 'POST', '/api/run/start', { origin })).status, 401)
  assert.equal((await call(port, 'POST', '/api/run/start', { cookie, origin: 'https://evil.example.com' })).status, 403)
  assert.equal((await call(port, 'POST', '/api/run/start', { cookie })).status, 403)
  assert.equal((await call(port, 'GET', '/api/run/start', { cookie, origin })).status, 405)
  assert.equal((await call(port, 'POST', '/api/run/stop', { cookie, origin })).status, 404)
  assert.deepEqual(ran, [])
  const good = await call(port, 'POST', '/api/run/start', { cookie, origin })
  assert.deepEqual(ran, ['start'])
  assert.equal(good.body.includes(KEY), false)
})
