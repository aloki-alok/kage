import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { appTree } from '../../../tests/app-tree.ts'
import { askBridge, holdControl, type Ask } from '../../runtime/app-control.ts'
import { appToken } from '../../runtime/owner-key.ts'

const APP = join(appTree(), 'src', 'cli', 'app.ts')

const run = (args: string[], env: NodeJS.ProcessEnv, cwd?: string) => new Promise<{ code: number; out: string }>(res =>
  execFile(process.execPath, [APP, ...args], { env, encoding: 'utf8', timeout: 30_000, ...cwd && { cwd } },
    (e, stdout, stderr) => res({ code: e ? Number(e.code ?? 1) : 0, out: stdout + stderr })))

async function appWithNoKey(t: { after: (fn: () => void) => void }, isSetUp: boolean) {
  const home = mkdtempSync(join(tmpdir(), 'kage-app-first-')), dir = join(home, '.config', 'kage')
  t.after(() => { rmSync(home, { recursive: true, force: true }) })
  mkdirSync(dir, { recursive: true })
  if (isSetUp) writeFileSync(join(dir, 'config.json'), '{"version":1}')
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, XDG_CONFIG_HOME: ____, ...base } = process.env
  const r = await run([], { ...base, HOME: home, KAGE_ENV: join(dir, 'env') })
  assert.equal(r.code, 1)
  return r
}

test('kage app before the setup says to run the setup', async t => {
  const r = await appWithNoKey(t, false)
  assert.match(r.out, /kage setup/)
  assert.doesNotMatch(r.out, /owner key/)
})

test('kage app after a setup that never started Kage says to start it', async t => {
  const r = await appWithNoKey(t, true)
  assert.match(r.out, /kage start/)
  assert.doesNotMatch(r.out, /not set up/)
})

test('kage app stop names the port fix when a program on the port never answers', async t => {
  const silent = createServer(() => {}).listen(0, '127.0.0.1')
  t.after(() => { silent.close() })
  await new Promise(r => silent.once('listening', r))
  const port = (silent.address() as AddressInfo).port
  const dir = mkdtempSync(join(tmpdir(), 'kage-app-cli-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, app: { port } }))
  writeFileSync(join(dir, 'owner.key'), 'c3'.repeat(32), { mode: 0o600 })
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, ...base } = process.env
  const r = await run(['stop'], { ...base, KAGE_ENV: join(dir, 'env'), NO_COLOR: '1' })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, new RegExp(`Another program holds port ${port}\\. Run kage config set app\\.port`))
  assert.doesNotMatch(r.out, /TimeoutError|at async/)
})

async function urlWithStoppedHub(t: { after: (fn: () => void) => void }, leftover: 'none' | 'stale socket file') {
  const silent = createServer(() => {}).listen(0, '127.0.0.1')
  t.after(() => { silent.close() })
  await new Promise(r => silent.once('listening', r))
  const port = (silent.address() as AddressInfo).port
  const home = mkdtempSync(join(tmpdir(), 'kage-app-hub-'))
  const dir = join(home, 'conf'), bin = join(home, 'bin'), calls = join(home, 'calls'), sock = join(dir, 'router.sock')
  for (const d of [dir, bin, join(home, 'Library/LaunchAgents'), join(home, '.config/systemd/user')]) mkdirSync(d, { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, name: 'kagetest', app: { port } }))
  writeFileSync(join(dir, 'owner.key'), 'c3'.repeat(32), { mode: 0o600 })
  writeFileSync(join(home, 'Library/LaunchAgents/dev.kage.hub.kagetest.plist'), '')
  writeFileSync(join(home, '.config/systemd/user/kage-kagetest.service'), '')
  if (leftover === 'stale socket file') writeFileSync(sock, '')
  writeFileSync(join(bin, 'fake-hub.mjs'), `import { createServer } from 'node:net'\nimport { rmSync } from 'node:fs'\nrmSync(process.argv[2], { force: true })\ncreateServer(c => c.end('{}\\n')).listen(process.argv[2])\nsetTimeout(() => process.exit(0), 20000)\n`)
  for (const tool of ['launchctl', 'systemctl']) {
    writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> '${calls}'\ncase "$*" in *kickstart*|*start\\ *) '${process.execPath}' '${join(bin, 'fake-hub.mjs')}' '${sock}' >/dev/null 2>&1 & ;; esac\n`)
    chmodSync(join(bin, tool), 0o755)
  }
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, XDG_CONFIG_HOME: ____, ...base } = process.env
  const r = await run(['url'], { ...base, HOME: home, PATH: `${bin}:${process.env.PATH}`, KAGE_ENV: join(dir, 'env'), NO_COLOR: '1' })
  return { ...r, calls: readFileSync(calls, 'utf8') }
}

const SERVICE_START = /(launchctl kickstart gui\/\d+\/dev\.kage\.hub\.kagetest|systemctl --user start kage-kagetest\.service)/

test('kage app url starts a stopped hub through its installed service', async t => {
  const r = await urlWithStoppedHub(t, 'none')
  assert.match(r.calls, SERVICE_START)
  assert.doesNotMatch(r.out, /not running|did not start/)
})

test('kage app url starts the hub when a dead hub left its socket file behind', async t => {
  const r = await urlWithStoppedHub(t, 'stale socket file')
  assert.match(r.calls, SERVICE_START)
  assert.doesNotMatch(r.out, /not running|did not start/)
})

for (const [how, waitMs] of [['answers at once', 0], ['is slow to answer', 1_600]] as const) test(`an app on old code that ${how} is never stopped while a call is going on`, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-app-call-')), key = 'c3'.repeat(32), asked: Ask[] = []
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'owner.key'), key, { mode: 0o600 })
  const hub = createServer(c => { c.end('{}\n') }).listen(join(dir, 'router.sock'))
  const app = await holdControl(dir, appToken(key), async ask => { asked.push(ask); if (asked.length === 1) await new Promise(r => setTimeout(r, waitMs)); return ask === 'mint' ? { url: 'http://still-the-same-app' } : { code: 'old', port: 1, talking: true } })
  t.after(() => { hub.close(); app?.close() })
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, ...base } = process.env
  const r = await run(['url'], { ...base, KAGE_ENV: join(dir, 'env'), NO_COLOR: '1' })
  assert.match(r.out, /still-the-same-app/)
  assert.ok(!asked.includes('stop'), asked.join(' '))
})

async function appOnOldCode(t: { after: (fn: () => Promise<void>) => void }, whenStopped: (env: NodeJS.ProcessEnv, close: () => void) => void, talking = () => false) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-app-reload-')), token = appToken('c3'.repeat(32))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'owner.key'), 'c3'.repeat(32), { mode: 0o600 })
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, ...base } = process.env
  const env = { ...base, KAGE_ENV: join(dir, 'env'), KAGE_APP_PORT_FROM: '19250', NO_COLOR: '1' }
  const app = await holdControl(dir, token, async ask => { if (ask === 'stop') whenStopped(env, () => app?.close()); return { code: 'old', port: 1, talking: talking() } })
  t.after(async () => { app?.close(); await run(['stop'], env); rmSync(dir, { recursive: true, force: true }) })
  const now = () => askBridge(dir, token, 'status')
  const end = async () => { await askBridge(dir, token, 'stop'); while (await now()) await new Promise(r => setTimeout(r, 50)) }
  return { dir, token, env, close: () => app?.close(), now, end }
}

test('a reload puts the new code in place of an open app', async t => {
  const app = await appOnOldCode(t, (_, close) => { close() })
  const r = await run(['reload'], app.env), now = await app.now()
  assert.equal(r.code, 0, r.out)
  assert.ok(now && now !== 'silent' && now.port && now.code !== 'old', JSON.stringify(now))
})

test('a call that starts just after a reload looked is not cut', async t => {
  let looks = 0, stops = 0
  const app = await appOnOldCode(t, () => { stops++ }, () => ++looks > 1)
  const r = await run(['reload'], app.env)
  assert.equal(r.code, 0, r.out)
  assert.equal(stops, 0)
})

test('a reload does not stop an app that is marked closed but still answers', async t => {
  let stops = 0
  const app = await appOnOldCode(t, () => { stops++ })
  writeFileSync(join(app.dir, 'app.closed'), '')
  const r = await run(['reload'], app.env)
  assert.equal(r.code, 0, r.out)
  assert.equal(stops, 0)
})

test('a reload never opens an app that is closed', async t => {
  const app = await appOnOldCode(t, () => {})
  app.close()
  const r = await run(['reload'], app.env)
  assert.equal(r.code, 0, r.out)
  assert.equal(await app.now(), undefined)
})

test('an app that the person is already closing when a reload starts stays closed', async t => {
  let reloading: ReturnType<typeof run> | undefined
  const app = await appOnOldCode(t, (env, close) => { reloading ??= run(['reload'], env).then(r => { close(); return r }) })
  assert.match((await run(['stop'], app.env)).out, /Closed the app/)
  assert.equal((await reloading!).code, 0)
  assert.equal(await app.now(), undefined)
})

test('an app that was closed and opened again is reloaded like any other', async t => {
  const first = await appOnOldCode(t, (_, close) => { close() }), hub = createServer(c => { c.end('{}\n') }).listen(join(first.dir, 'router.sock'))
  t.after(() => { hub.close() })
  await run(['stop'], first.env)
  assert.equal((await run(['url'], first.env)).code, 0)
  await first.end()
  const old = await holdControl(first.dir, first.token, async ask => { if (ask === 'stop') old?.close(); return { code: 'old', port: 1, talking: false } })
  await run(['reload'], first.env)
  const now = await first.now()
  assert.ok(now && now !== 'silent' && now.code !== 'old', JSON.stringify(now))
})

test('an app that the person closes in the middle of a reload stays closed', async t => {
  let closing: ReturnType<typeof run> | undefined
  const app = await appOnOldCode(t, (env, close) => { if (closing) close(); else closing = run(['stop'], env) })
  const r = await run(['reload'], app.env)
  assert.equal(r.code, 0, r.out)
  assert.match((await closing!).out, /Closed the app/)
  assert.equal(await app.now(), undefined)
})

test('an app opened from a folder that is deleted later can still start Claude', async t => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kage-app-home-'))), from = join(realpathSync(mkdtempSync(join(tmpdir(), 'kage-app-from-'))), 'project'), bin = join(dir, 'bin')
  mkdirSync(bin)
  mkdirSync(from)
  writeFileSync(join(bin, 'claude'), `#!${process.execPath}\nprocess.cwd()\nconsole.log('{"loggedIn":true}')\n`, { mode: 0o755 })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'owner.key'), 'c3'.repeat(32), { mode: 0o600 })
  const hub = createServer(c => { c.end('{}\n') }).listen(join(dir, 'router.sock'))
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, ...base } = process.env
  const env = { ...base, PATH: `${bin}:${base.PATH}`, KAGE_ENV: relative(from, join(dir, 'env')), KAGE_APP_PORT_FROM: '19150', NO_COLOR: '1' }
  t.after(async () => { await run(['stop'], { ...env, KAGE_ENV: join(dir, 'env') }); hub.close(); rmSync(dir, { recursive: true, force: true }) })
  const opened = await run(['url'], env, from)
  rmSync(dirname(from), { recursive: true })
  const link = new URL(/http:\S+/.exec(opened.out)![0])
  const cookie = (await fetch(link, { redirect: 'manual' })).headers.get('set-cookie')!.split(';')[0]!
  const asked = await fetch(new URL('/api/run/claude-status', link), { method: 'POST', headers: { cookie, origin: link.origin, 'content-type': 'application/json' }, body: '{}' })
  assert.equal(asked.status, 200)
  assert.equal((await asked.json() as { ok: boolean }).ok, true)
})
