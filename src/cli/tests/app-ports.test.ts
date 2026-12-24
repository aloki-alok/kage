import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { appCandidates, askBridge } from '../../runtime/app-control.ts'
import { PORTS } from '../../core/connect.ts'
import { appToken } from '../../runtime/owner-key.ts'
import { appTree } from '../../../tests/app-tree.ts'

const holding = (server: Server, port: number) => new Promise<boolean>(done => {
  server.once('error', () => done(false)).listen(port, '127.0.0.1', () => done(true))
})
const taken = async (port: number) => {
  const probe = createServer()
  if (!await holding(probe, port)) return true
  await new Promise(r => probe.close(r))
  return false
}

async function throwawayRange() {
  for (;;) {
    const from = 20_000 + Math.floor(Math.random() * 20_000)
    if (!await taken(from) && !await taken(from + 1)) return from
  }
}

async function stranger(t: TestContext, port = 0) {
  const got: string[] = []
  const server = createServer(c => { c.on('data', b => got.push(String(b))); c.on('error', () => {}); c.setTimeout(500, () => c.destroy()) })
  assert.ok(await holding(server, port))
  t.after(() => { server.close() })
  return { port: (server.address() as AddressInfo).port, got, leave: () => new Promise(r => server.close(r)) }
}

function running(tree: string) {
  return execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).split('\n')
    .filter(line => line.includes(`${tree.split('/').at(-1)}/src/cli/app.ts bridge`)).map(line => Number(line.trim().split(' ')[0]))
}

async function timed<T>(work: Promise<T>) {
  const start = Date.now()
  return { got: await work, seconds: (Date.now() - start) / 1000 }
}

function install(t: TestContext) {
  const tree = appTree(), closing: (() => Promise<unknown>)[] = []
  t.after(async () => {
    for (const close of closing) await close()
    for (const pid of running(tree)) process.kill(pid, 'SIGKILL')
    rmSync(tree, { recursive: true, force: true })
  })
  return { tree, closing }
}

async function owner({ tree, closing }: ReturnType<typeof install>, from: number, key: string, app: object = {}) {
  const home = mkdtempSync(join(tmpdir(), 'kg-')), dir = join(home, 'c'), bin = join(home, 'bin')
  mkdirSync(dir, { mode: 0o700 })
  mkdirSync(bin)
  for (const tool of ['launchctl', 'systemctl']) { writeFileSync(join(bin, tool), '#!/bin/sh\nexit 1\n'); chmodSync(join(bin, tool), 0o755) }
  const configure = (settings: object) => writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, app: settings }))
  configure(app)
  writeFileSync(join(dir, 'owner.key'), key.repeat(32), { mode: 0o600 })
  const hub = createServer(c => { c.on('error', () => {}); c.end('{}\n') })
  await new Promise<void>(r => hub.listen(join(dir, 'router.sock'), r))
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, XDG_CONFIG_HOME: ____, ...base } = process.env
  const env = { ...base, HOME: home, PATH: `${bin}:${process.env.PATH}`, KAGE_ENV: join(dir, 'env'), KAGE_APP_PORT_FROM: String(from), NO_COLOR: '1' }
  const kage = (mode: string) => new Promise<{ code: number; out: string }>(done => execFile(process.execPath, [join(tree, 'src', 'cli', 'app.ts'), mode], { env, encoding: 'utf8', timeout: 40_000 },
    (e, stdout, stderr) => done({ code: e ? Number(e.code ?? 1) : 0, out: (stdout + stderr).trim() })))
  closing.push(async () => {
    await kage('stop')
    hub.close()
    rmSync(home, { recursive: true, force: true })
  })
  return { dir, env, kage, configure, bridges: () => running(tree), token: appToken(key.repeat(32)), log: () => existsSync(join(dir, 'app.log')) ? readFileSync(join(dir, 'app.log'), 'utf8') : '' }
}

async function page(got: { code: number; out: string }) {
  assert.equal(got.code, 0, got.out)
  const opened = await fetch(got.out, { redirect: 'manual' })
  assert.equal(opened.status, 303)
  const home = new URL('/', got.out)
  const served = await fetch(home, { headers: { cookie: opened.headers.get('set-cookie')!.split(';')[0]! } })
  assert.match(await served.text(), /<title>Kage<\/title>/)
  return Number(home.port)
}

const post = (port: number, path: string, token: string) => fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, connection: 'close' } }).then(r => r.status)

test('the ports tried leave out the connector ports and the phone port', () => {
  const tried = appCandidates({})
  assert.equal(tried[0], 8798)
  assert.ok(tried.length > 20)
  for (const port of [...Object.values(PORTS), 8799, 8796, 8801, 8444]) assert.ok(!tried.includes(port), String(port))
  assert.deepEqual(appCandidates({ remembered: 8815 }).slice(0, 2), [8815, 8798])
  assert.equal(appCandidates({ remembered: 8799 })[0], 8798)
  assert.deepEqual(appCandidates({ configured: 9000, remembered: 8815 }), [9000])
})

test('a program on the first port gets nothing, and Kage opens on another port it then keeps', async t => {
  const from = await throwawayRange(), other = await stranger(t, from)
  const me = await owner(install(t), from, 'a1')
  const port = await page(await me.kage('url'))
  assert.notEqual(port, from)
  assert.equal(readFileSync(join(me.dir, 'app.port'), 'utf8').trim(), String(port))
  assert.deepEqual(other.got, [])
  assert.equal((await me.kage('stop')).code, 0)
  await other.leave()
  assert.equal(await page(await me.kage('url')), port)
})

test('two owners opening at once each get a page, and each refuses the other', async t => {
  const from = await throwawayRange(), tree = install(t)
  const one = await owner(tree, from, 'a1'), two = await owner(tree, from, 'b2')
  const [a, b] = await Promise.all([one.kage('url'), two.kage('url')])
  const first = await page(a), second = await page(b)
  assert.notEqual(first, second)
  for (const path of ['/mint', '/stop']) {
    assert.equal(await post(first, path, two.token), 401)
    assert.equal(await post(second, path, one.token), 401)
  }
  for (const ask of ['status', 'mint', 'stop'] as const) assert.deepEqual(await askBridge(one.dir, two.token, ask), { refused: true })
  assert.equal(await page(await one.kage('url')), first)
})

test('two opens of one account at the same moment start one bridge', async t => {
  const from = await throwawayRange()
  const me = await owner(install(t), from, 'a1')
  const [a, b] = await Promise.all([me.kage('url'), me.kage('url')])
  assert.equal(await page(a), await page(b))
  assert.equal(me.log().match(/listening on/g)?.length, 1, me.log())
})

async function olderBridge(t: TestContext, dir: string, from: number) {
  const old = join(dir, '..', 'older'), heard = join(old, 'heard')
  mkdirSync(join(old, 'src', 'cli'), { recursive: true })
  writeFileSync(join(old, 'src', 'cli', 'app.ts'), `import { createServer } from 'node:http'\nimport { appendFileSync } from 'node:fs'\ncreateServer((q, s) => { appendFileSync(${JSON.stringify(heard)}, q.url + JSON.stringify(q.headers)); s.end('{"app":"kage-app-bridge"}') }).listen(${from}, '127.0.0.1')\n`)
  const log = openSync(join(dir, 'app.log'), 'a')
  const child = spawn(process.execPath, [join(old, 'src', 'cli', 'app.ts'), 'serve'], { stdio: ['ignore', log, log] })
  const ended = Promise.race([new Promise(r => child.once('exit', (_, signal) => r(signal))), sleep(20_000, 'still running', { ref: false })])
  t.after(() => { child.kill('SIGKILL') })
  for (let i = 0; i < 100 && !await taken(from); i++) await sleep(50)
  return { heard, ended }
}

test('a bridge from before the socket is ended without being sent anything, wherever it listens', async t => {
  const from = await throwawayRange()
  const me = await owner(install(t), from, 'a1')
  const older = await olderBridge(t, me.dir, from)
  assert.equal(await page(await me.kage('url')), from)
  assert.equal(await older.ended, 'SIGTERM')
  assert.equal(existsSync(older.heard), false)
})

test('stop ends a bridge from before the socket', async t => {
  const from = await throwawayRange()
  const me = await owner(install(t), from, 'a1')
  const older = await olderBridge(t, me.dir, from)
  assert.match((await me.kage('stop')).out, /Closed the app/)
  assert.equal(await older.ended, 'SIGTERM')
  assert.equal(existsSync(older.heard), false)
})

async function wedged(t: TestContext) {
  const from = await throwawayRange()
  const me = await owner(install(t), from, 'a1')
  const port = await page(await me.kage('url')), [pid] = me.bridges()
  process.kill(pid!, 'SIGSTOP')
  return { me, port, pid: pid! }
}

test('a bridge that holds the socket and never answers is ended, and Kage opens', async t => {
  const { me, port, pid } = await wedged(t)
  const opened = await timed(me.kage('url'))
  assert.equal(await page(opened.got), port)
  assert.ok(opened.seconds < 20, `took ${opened.seconds}s`)
  assert.equal(me.bridges().includes(pid), false)
})

test('two opens that find the same silent bridge leave one new bridge', async t => {
  const { me } = await wedged(t)
  const [a, b] = await Promise.all([me.kage('url'), me.kage('url')])
  assert.equal(await page(a), await page(b))
  assert.equal(me.bridges().length, 1)
})

test('a bridge that is only slow to wake is kept', async t => {
  const { me, port, pid } = await wedged(t)
  setTimeout(() => process.kill(pid, 'SIGCONT'), 3_000)
  assert.equal(await page(await me.kage('url')), port)
  for (let i = 0; i < 100 && me.bridges().length > 1; i++) await sleep(50)
  assert.deepEqual(me.bridges(), [pid])
  assert.doesNotMatch(me.log(), /another bridge holds/)
})

test('stop ends a bridge that never answers', async t => {
  const { me } = await wedged(t)
  const stopped = await timed(me.kage('stop'))
  assert.match(stopped.got.out, /Closed the app/)
  assert.ok(stopped.seconds < 20, `took ${stopped.seconds}s`)
  assert.deepEqual(me.bridges(), [])
})

test('a silent socket held by something that is not a bridge ends the open with a sentence, and nothing is signalled', async t => {
  const me = await owner(install(t), await throwawayRange(), 'a1')
  const held: Socket[] = [], holder = createServer(c => { held.push(c) })
  await new Promise<void>(r => holder.listen(join(me.dir, 'app.sock'), r))
  t.after(() => { for (const c of held) c.destroy(); holder.close() })
  const opened = await timed(me.kage('url'))
  assert.equal(opened.got.code, 1)
  assert.match(opened.got.out, /stopped answering. Restart this computer/)
  assert.ok(opened.seconds < 20, `took ${opened.seconds}s`)
  assert.equal(me.log(), '')
})

test('a port that cannot be remembered still opens, and the log says so once', async t => {
  const from = await throwawayRange()
  const me = await owner(install(t), from, 'a1')
  writeFileSync(join(me.dir, 'app.port'), String(from), { mode: 0o400 })
  assert.equal(await page(await me.kage('url')), from)
  assert.equal(me.log().match(/could not remember port/g)?.length, 1, me.log())
  assert.equal(me.bridges().length, 1)
})

test('a deleted log and a new owner key still replace the bridge, found by its socket', async t => {
  const from = await throwawayRange()
  const me = await owner(install(t), from, 'a1')
  const port = await page(await me.kage('url')), [old] = me.bridges()
  rmSync(join(me.dir, 'app.log'))
  writeFileSync(join(me.dir, 'owner.key'), 'd4'.repeat(32), { mode: 0o600 })
  const opened = await timed(me.kage('url'))
  assert.equal(await page(opened.got), port)
  assert.ok(opened.seconds < 20, `took ${opened.seconds}s`)
  assert.equal(me.bridges().includes(old!), false)
})

test('a bridge holding an older owner key is replaced', async t => {
  const from = await throwawayRange()
  const me = await owner(install(t), from, 'a1')
  const port = await page(await me.kage('url'))
  writeFileSync(join(me.dir, 'owner.key'), 'd4'.repeat(32), { mode: 0o600 })
  assert.equal(await page(await me.kage('url')), port)
  assert.equal(await post(port, '/mint', me.token), 401)
  assert.equal(me.log().match(/listening on/g)?.length, 2, me.log())
})

test('a port the owner set is kept: a program on it gives the error and gets nothing', async t => {
  const from = await throwawayRange(), other = await stranger(t)
  const me = await owner(install(t), from, 'a1', { port: other.port })
  const got = await me.kage('url')
  assert.equal(got.code, 1)
  assert.match(got.out, new RegExp(`Another program uses port ${other.port}`))
  assert.equal(await taken(from), false)
  assert.deepEqual(other.got, [])
})

test('a port the owner sets while a bridge runs elsewhere moves the bridge there', async t => {
  const from = await throwawayRange(), chosen = from + 1
  const me = await owner(install(t), from, 'a1')
  const port = await page(await me.kage('url'))
  me.configure({ port: chosen })
  assert.equal(await page(await me.kage('url')), chosen)
  assert.equal(await taken(port), false)
})
