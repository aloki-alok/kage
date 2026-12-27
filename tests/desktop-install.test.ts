import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { intact } from '../src/runtime/core-files.ts'
import { askSocket } from '../src/runtime/hub-client.ts'
import { appToken, readOwnerKey } from '../src/runtime/owner-key.ts'
import { prepare } from '../src/runtime/desktop-start.ts'
import { coreEnv } from '../src/runtime/service-run.ts'
import { put } from './fake-bundle.ts'

const REPO = join(import.meta.dirname, '..')
const FAKE_CLAUDE = join(REPO, 'tests', 'fake-claude.ts')

const FAKE_SYSTEMCTL = `#!${process.execPath}
const { spawn } = require('node:child_process')
const { appendFileSync, openSync, readFileSync, writeFileSync } = require('node:fs')
const home = process.env.HOME, args = process.argv.slice(2), verb = args[1]
appendFileSync(home + '/service-calls', args.join(' ') + '\\n')
const pid = () => { try { const p = Number(readFileSync(home + '/hub.pid', 'utf8')); process.kill(p, 0); return p } catch { return 0 } }
if (verb === 'restart' && pid()) process.kill(pid(), 'SIGKILL')
if (verb === 'restart' || ((verb === 'start' || verb === 'enable') && !pid())) {
  const unit = readFileSync(home + '/.config/systemd/user/' + args.at(-1), 'utf8')
  const [, node, hub] = /ExecStart="(.+)" "(.+)"/.exec(unit), [, path, envFile] = /Environment="PATH=(.+)" "KAGE_ENV=(.+)"/.exec(unit)
  const log = openSync(require('node:path').dirname(envFile) + '/hub.log', 'a')
  const child = spawn(node, [hub], { cwd: home, detached: true, stdio: ['ignore', log, log], env: { HOME: home, PATH: path, KAGE_ENV: envFile, KAGE_TELEMETRY: 'off', TMUX_TMPDIR: home } })
  writeFileSync(home + '/hub.pid', String(child.pid))
  child.unref()
}
`

function realBundle(resources: string) {
  const bundle = join(resources, 'kage')
  const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: REPO, encoding: 'utf8' }).split('\0')
  for (const file of tracked.filter(f => f && !/^(desktop|app|docs|tests)\//.test(f) && existsSync(join(REPO, f)))) cpSync(join(REPO, file), join(bundle, file), { verbatimSymlinks: true })
  put(join(bundle, 'app', 'dist', 'index.html'), '<!doctype html><title>Kage</title>')
  execFileSync('cp', ['-R', realpathSync(join(REPO, 'node_modules')), join(bundle, 'node_modules')])
  const packages = join(bundle, 'node_modules', '@anthropic-ai')
  const builds = readdirSync(packages).filter(n => existsSync(join(packages, n, 'claude')))
  assert.ok(builds.length > 0, 'the packages carry a claude program')
  for (const name of builds) put(join(packages, name, 'claude'), `#!/bin/sh\nexec '${process.execPath}' '${FAKE_CLAUDE}' "$@"\n`, 0o755)
  mkdirSync(join(resources, 'node', 'bin'), { recursive: true })
  symlinkSync(process.execPath, join(resources, 'node', 'bin', 'node'))
  return bundle
}

const freePort = () => new Promise<number>(done => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number }
    server.close(() => done(port))
  })
})

const run = (bundle: string, env: Record<string, string>) => new Promise<{ code: number; out: string; err: string }>(done => {
  execFile(process.execPath, [join(bundle, 'src', 'cli', 'desktop.ts'), 'url'], { env, encoding: 'utf8', timeout: 120_000 }, (e, out, err) => done({ code: e ? 1 : 0, out, err }))
})

async function signIn(url: string) {
  const origin = new URL(url).origin
  const signed = await fetch(url, { redirect: 'manual' })
  const cookie = String(signed.headers.get('set-cookie')).split(';')[0]!
  const chat = async () => ((await (await fetch(`${origin}/api/chat?key=dm`, { headers: { cookie } })).json()) as { entries?: { kind: string; text: string }[] }).entries ?? []
  const tell = (text: string) => fetch(`${origin}/api/act/tell`, { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ key: 'dm', text }) })
  return { chat, tell }
}

test('a clean home goes from nothing to a real hub that answers, with no claude on the PATH', { skip: process.platform !== 'linux', timeout: 400_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'kage-clean-')), home = join(root, 'home'), bin = join(root, 'bin')
  mkdirSync(home)
  put(join(bin, 'systemctl'), FAKE_SYSTEMCTL, 0o755)
  put(join(bin, 'loginctl'), '#!/bin/sh\necho yes\n', 0o755)
  put(join(bin, 'launchctl'), '#!/bin/sh\nexit 1\n', 0o755)
  const system = (process.env.PATH ?? '').split(delimiter).filter(d => !existsSync(join(d, 'claude')))
  const env = { HOME: home, PATH: [bin, dirname(process.execPath), ...system].join(delimiter) }
  const support = join(home, 'Library', 'Application Support', 'Kage'), envFile = join(home, '.config', 'kage', 'env')
  for (const [name, path] of [['claude', ''], ['systemctl', join(bin, 'systemctl')], ['launchctl', join(bin, 'launchctl')]]) {
    const found = spawnSync('sh', ['-c', `command -v ${name}`], { env: { PATH: coreEnv(join(support, 'current'), env).PATH! }, encoding: 'utf8' })
    assert.equal(found.stdout.trim(), path, `${name} must be ${path || 'absent'}`)
  }
  const bundle = realBundle(join(root, 'Applications', 'Kage.app', 'Contents', 'Resources'))
  const sock = join(dirname(envFile), 'router.sock')
  const stop = () => {
    if (!existsSync(join(home, 'hub.pid'))) return
    try { process.kill(Number(readFileSync(join(home, 'hub.pid'), 'utf8')), 'SIGKILL') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
  }
  const log = () => { try { return readFileSync(join(dirname(envFile), 'hub.log'), 'utf8').slice(-4000) } catch { return 'no hub log' } }
  let bridge = ''
  try {
    const steps: string[] = []
    await prepare({ bundle, support, envFile, env, waitMs: 60_000, say: s => steps.push(s), locked: async () => false, answers: () => askSocket(sock, { type: 'board' }, 2_000).then(() => true, () => false) })
      .catch(e => { throw new Error(`${(e as Error).message}\n${log()}`) })
    assert.deepEqual(steps, ['Putting Kage in place', 'Starting Kage'])
    const started = performance.now()
    assert.equal(intact(join(support, 'current')), true)
    t.diagnostic(`checking the installed core took ${Math.round(performance.now() - started)} ms`)
    const config = join(dirname(envFile), 'config.json')
    assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), { version: 1, askOtherAgents: false, afk: { on: false }, telemetry: { on: false } })
    writeFileSync(config, JSON.stringify({ version: 1, app: { port: await freePort() } }))
    const settled = () => [readFileSync(config, 'utf8'), readFileSync(join(home, 'service-calls'), 'utf8'), readlinkSync(join(support, 'current')), statSync(join(support, 'current', 'hub.ts')).mtimeMs, readFileSync(join(home, 'hub.pid'), 'utf8')]
    const before = settled()

    const first = await run(bundle, env)
    assert.equal(first.code, 0, `${first.out}\n${first.err}\n${log()}`)
    assert.match(first.out, /^step Opening Kage\nhttp:\/\/127\.0\.0\.1:\d+\//)
    const url = first.out.trim().split('\n').at(-1)!
    bridge = new URL(url).origin
    const app = await signIn(url)
    await app.tell('say hello')
    let replies: string[] = []
    for (const end = Date.now() + 40_000; Date.now() < end && !replies.includes('echo: say hello'); await new Promise(r => setTimeout(r, 300))) replies = (await app.chat()).filter(e => e.kind === 'reply').map(e => e.text)
    assert.ok(replies.includes('echo: say hello'), `${JSON.stringify(replies)}\n${log()}`)
    assert.equal((await run(bundle, env)).code, 0)
    assert.deepEqual(settled(), before)
  } finally {
    if (bridge) await fetch(`${bridge}/stop`, { method: 'POST', headers: { authorization: `Bearer ${appToken(readOwnerKey(dirname(envFile)))}` } })
    stop()
    rmSync(root, { recursive: true, force: true })
  }
})
