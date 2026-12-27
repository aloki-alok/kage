import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { appTree } from '../../../tests/app-tree.ts'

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
