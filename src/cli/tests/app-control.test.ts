import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { codeOf } from '../../runtime/app-build.ts'
import { install, owner, page, throwawayRange, timed, type Owner } from './app-rig.ts'

function stubLsof(tree: string) {
  const file = join(tree, 'src', 'runtime', 'app-control.ts'), stub = join(tree, 'lsof'), how = join(tree, 'lsof.how'), calls = join(tree, 'lsof.calls')
  const text = readFileSync(file, 'utf8')
  const ps = join(tree, 'ps')
  assert.ok(text.includes("'/usr/sbin/lsof'") && text.includes("'/bin/ps'"))
  writeFileSync(file, text.replaceAll("'/usr/sbin/lsof'", JSON.stringify(stub)).replaceAll("'/bin/ps'", JSON.stringify(ps)))
  writeFileSync(ps, `#!/bin/sh\n/bin/ps "$@" | grep -e '${basename(tree)}' -e '/fake/src/cli/' || true\n`)
  chmodSync(ps, 0o755)
  writeFileSync(stub, `#!/bin/sh\necho "$@" >> '${calls}'\n[ -f '${how}' ] && . '${how}'\nexec /usr/sbin/lsof "$@"\n`)
  chmodSync(stub, 0o755)
  for (const warm of [ps, stub]) spawnSync(warm, ['-v'])
  rmSync(calls, { force: true })
  return {
    calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).length : 0),
    slow: (seconds: number) => writeFileSync(how, `sleep ${seconds}\n`),
    hang: () => writeFileSync(how, 'exec sleep 45\n'),
    heal: () => rmSync(how, { force: true }),
  }
}

async function rig(t: TestContext, keys = ['a1']) {
  const from = await throwawayRange(), tree = install(t), lsof = stubLsof(tree.tree)
  const owners: Owner[] = []
  for (const key of keys) owners.push(await owner(tree, from, key))
  t.after(() => lsof.heal())
  return { lsof, tree: tree.tree, me: owners[0]!, other: owners[1]! }
}

test('a fresh start with no other bridge around never runs lsof', async t => {
  const { lsof, me } = await rig(t)
  await page(await me.kage('url'))
  assert.equal(lsof.calls(), 0)
})

for (const seconds of [1, 1.5]) test(`Kage opens when lsof takes ${seconds} s and another Kage is running`, async t => {
  const { lsof, me, other } = await rig(t, ['a1', 'b2'])
  await page(await other.kage('url'))
  lsof.slow(seconds)
  await page(await me.kage('url'))
  assert.equal(me.bridges().length, 2)
})

test('a hung lsof neither stops Kage from opening nor from closing', async t => {
  const { lsof, me, other } = await rig(t, ['a1', 'b2'])
  await page(await other.kage('url'))
  lsof.hang()
  const opened = await timed(me.kage('url'))
  await page(opened.got)
  assert.ok(opened.seconds < 15, `open took ${opened.seconds}s`)
  const stopped = await timed(me.kage('stop'))
  assert.match(stopped.got.out, /Closed the app/)
  assert.ok(stopped.seconds < 15, `stop took ${stopped.seconds}s`)
})

const ASKS_LSOF = !existsSync('/proc/self/fd')

if (ASKS_LSOF) test('a silent bridge is left alone when lsof cannot say whose it is', async t => {
  const { lsof, me } = await rig(t)
  await page(await me.kage('url'))
  const [pid] = me.bridges()
  process.kill(pid!, 'SIGSTOP')
  lsof.hang()
  const opened = await timed(me.kage('url'))
  assert.match(opened.got.out, /stopped answering/)
  assert.ok(opened.seconds < 20, `took ${opened.seconds}s`)
  assert.deepEqual(me.bridges(), [pid])
})

function look(t: TestContext, me: Owner, source: string, stdio: ('ignore' | number)[], env: object = {}) {
  const at = join(me.dir, '..', 'fake', 'src', 'cli')
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, 'app.ts'), source)
  const child = spawn(process.execPath, [join(at, 'app.ts'), 'bridge'], { stdio, env: { ...me.env, ...env } })
  t.after(() => { child.kill('SIGKILL') })
  return { alive: () => child.exitCode === null && child.signalCode === null }
}

test('a process that only reads our log is never signalled', async t => {
  const { me } = await rig(t)
  await page(await me.kage('url'))
  const log = join(me.dir, 'app.log')
  const reader = look(t, me, 'setInterval(() => {}, 1000)\n', [openSync(log, 'r'), openSync(log, 'r'), 'ignore'])
  await sleep(300)
  assert.match((await me.kage('stop')).out, /Closed the app/)
  await page(await me.kage('url'))
  assert.equal(reader.alive(), true)
})

test('a deleted app.sock still leaves one bridge for the folder', async t => {
  const { me } = await rig(t)
  const port = await page(await me.kage('url')), [old] = me.bridges()
  rmSync(join(me.dir, 'app.sock'))
  assert.equal(await page(await me.kage('url')), port)
  assert.equal(me.bridges().length, 1)
  assert.notEqual(me.bridges()[0], old)
  assert.equal(await page(await me.kage('url')), port)
  assert.equal(me.bridges().length, 1)
})

const LEAVES = (on: 'stop' | 'SIGTERM') => `import { createServer } from 'node:net'
setInterval(() => {}, 1000)
let asked = 0
const server = createServer(c => { c.on('error', () => {}); c.on('data', b => {
  const { ask } = JSON.parse(String(b))
  if (ask === 'status') return c.end(JSON.stringify({ code: 'old', port: 1 }) + '\\n')
  c.end('{}\\n', () => { if (${JSON.stringify(on)} === 'stop') server.close() })
}) })
process.on('SIGTERM', () => ${on === 'SIGTERM' ? 'server.close()' : 'process.exit()'})
server.listen(process.env.FOLDER + '/app.sock')
`

for (const on of ['stop', 'SIGTERM'] as const) test(`a process that stops being our bridge on ${on} is not signalled again`, async t => {
  const { me } = await rig(t)
  const old = look(t, me, LEAVES(on), ['ignore', 'ignore', 'ignore'], { FOLDER: me.dir })
  for (let i = 0; i < 100 && !existsSync(join(me.dir, 'app.sock')); i++) await sleep(50)
  await page(await me.kage('url'))
  assert.equal(old.alive(), true)
})

const REPLACED = `import { openSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
const sock = process.env.FOLDER + '/app.sock'
setTimeout(() => process.exit(), 40000)
if (process.env.NEWCOMER) {
  const answer = createServer(c => { c.on('error', () => {}); c.on('data', () => c.end(JSON.stringify({ code: process.env.CODE, port: 1, url: 'http://newcomer' }) + '\\n')) })
  const take = () => answer.listen(sock)
  answer.on('error', () => setTimeout(take, 50))
  setTimeout(take, 100)
} else {
  let asked = 0
  const server = createServer(c => { c.on('error', () => {}); c.on('data', b => {
    if (JSON.parse(String(b)).ask === 'stop') return c.end('{}\\n', () => { server.close(); setTimeout(() => process.exit(), 100) })
    if (++asked === 1) return
    const log = openSync(process.env.FOLDER + '/app.log', 'a')
    const next = spawn(process.execPath, [process.argv[1], 'bridge'], { detached: true, stdio: ['ignore', log, log], env: { ...process.env, NEWCOMER: '1' } })
    next.unref()
    console.log(next.pid)
    setTimeout(() => c.end(JSON.stringify({ code: 'old', port: 1 }) + '\\n'), 1500)
  }) })
  server.listen(sock)
}
`

test('a bridge that replaced the silent one during the wait is kept', async t => {
  const { me, tree } = await rig(t)
  const said = join(me.dir, '..', 'newcomer')
  look(t, me, REPLACED, ['ignore', openSync(said, 'w'), 'ignore'], { FOLDER: me.dir, CODE: codeOf(join(tree, 'src', 'cli', 'app.ts')) })
  for (let i = 0; i < 100 && !existsSync(join(me.dir, 'app.sock')); i++) await sleep(50)
  const got = await me.kage('url')
  const pid = Number(readFileSync(said, 'utf8'))
  t.after(() => { try { process.kill(pid, 'SIGKILL') } catch (e) { assert.equal((e as NodeJS.ErrnoException).code, 'ESRCH') } })
  assert.equal(got.out, 'http://newcomer')
  assert.doesNotThrow(() => process.kill(pid, 0))
})

test('a folder Kage cannot write ends with one sentence', async t => {
  const { me } = await rig(t)
  chmodSync(me.dir, 0o500)
  const got = await me.kage('url').finally(() => chmodSync(me.dir, 0o700))
  assert.equal(got.code, 1)
  assert.match(got.out, /^Kage cannot write to its settings folder\.[^\n]*press Try again\.$/)
})

test('kage app closes the folder to other accounts', async t => {
  const { me } = await rig(t)
  chmodSync(me.dir, 0o775)
  await page(await me.kage('url'))
  assert.equal(statSync(me.dir).mode & 0o777, 0o700)
})
