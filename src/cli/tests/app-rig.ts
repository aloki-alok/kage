import { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appToken } from '../../runtime/owner-key.ts'
import { appTree } from '../../../tests/app-tree.ts'

export const holding = (server: Server, port: number) => new Promise<boolean>(done => {
  server.once('error', () => done(false)).listen(port, '127.0.0.1', () => done(true))
})
export const taken = async (port: number) => {
  const probe = createServer()
  if (!await holding(probe, port)) return true
  await new Promise(r => probe.close(r))
  return false
}

export async function throwawayRange() {
  for (;;) {
    const from = 20_000 + Math.floor(Math.random() * 20_000)
    if (!await taken(from) && !await taken(from + 1)) return from
  }
}

function running(tree: string) {
  return execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).split('\n')
    .filter(line => line.includes(`${tree.split('/').at(-1)}/src/cli/app.ts bridge`)).map(line => Number(line.trim().split(' ')[0]))
}

export async function timed<T>(work: Promise<T>) {
  const start = Date.now()
  return { got: await work, seconds: (Date.now() - start) / 1000 }
}

export function install(t: TestContext) {
  const tree = appTree(), closing: (() => Promise<unknown>)[] = []
  t.after(async () => {
    for (const close of closing) await close()
    for (const pid of running(tree)) process.kill(pid, 'SIGKILL')
    rmSync(tree, { recursive: true, force: true })
  })
  return { tree, closing }
}

export async function owner({ tree, closing }: ReturnType<typeof install>, from: number, key: string, app: object = {}) {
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
  const env = { ...base, HOME: home, PATH: `${bin}:${process.env.PATH}`, KAGE_ENV: join(dir, 'env'), KAGE_APP_PORT_FROM: String(from), NO_COLOR: '1', NODE_OPTIONS: '--disable-warning=ExperimentalWarning' }
  const kage = (mode: string) => new Promise<{ code: number; out: string }>(done => execFile(process.execPath, [join(tree, 'src', 'cli', 'app.ts'), mode], { env, encoding: 'utf8', timeout: 40_000 },
    (e, stdout, stderr) => done({ code: e ? Number(e.code ?? 1) : 0, out: (stdout + stderr).trim() })))
  closing.push(async () => {
    await kage('stop')
    hub.close()
    rmSync(home, { recursive: true, force: true })
  })
  return { dir, env, kage, configure, bridges: () => running(tree), token: appToken(key.repeat(32)), log: () => existsSync(join(dir, 'app.log')) ? readFileSync(join(dir, 'app.log'), 'utf8') : '' }
}

export async function page(got: { code: number; out: string }) {
  assert.equal(got.code, 0, got.out)
  const opened = await fetch(got.out, { redirect: 'manual' })
  assert.equal(opened.status, 303)
  const home = new URL('/', got.out)
  const served = await fetch(home, { headers: { cookie: opened.headers.get('set-cookie')!.split(';')[0]! } })
  assert.match(await served.text(), /<title>Kage<\/title>/)
  return Number(home.port)
}

export type Owner = Awaited<ReturnType<typeof owner>>
