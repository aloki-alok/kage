import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appBridge } from '../src/runtime/app-bridge.ts'
import { appToken } from '../src/runtime/owner-key.ts'
import { call } from '../src/runtime/tests/app-bridge-setup.ts'

const HUB = new URL('../hub.ts', import.meta.url).pathname
const FAKE_CLAUDE = new URL('./fake-claude.ts', import.meta.url).pathname

export function emptyInstall() {
  const home = mkdtempSync(join(tmpdir(), 'kage-local-'))
  const dir = join(home, '.config', 'kage'), bin = join(home, 'bin')
  for (const d of [dir, bin, join(home, 'tmux'), join(home, 'dist')]) mkdirSync(d, { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, autoUpdate: false, report: { enabled: false } }))
  chmodSync(join(dir, 'config.json'), 0o600)
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec '${process.execPath}' '${FAKE_CLAUDE}' "$@"\n`, { mode: 0o755 })
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, TMUX_TMPDIR: join(home, 'tmux'), KAGE_ENV: join(dir, 'env'), KAGE_TELEMETRY: 'off' }
  return { home, dir, env }
}

export async function until<T>(what: string, ms: number, look: () => Promise<T | undefined | false>, log: () => string): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const got = await look()
    if (got) return got
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error(`no ${what}\n${log().slice(-6000)}`)
}

export async function startHub(at: ReturnType<typeof emptyInstall>, extra: Record<string, string> = {}) {
  let out = ''
  const hub = spawn(process.execPath, [HUB], { cwd: at.home, detached: true, env: { ...at.env, ...extra } })
  const exited = new Promise(ok => hub.on('exit', ok))
  const logFile = join(at.dir, 'hub.log')
  for (const stream of [hub.stdout, hub.stderr]) stream.on('data', b => { out += b })
  const log = () => out + (existsSync(logFile) ? readFileSync(logFile, 'utf8').slice(-4000) : '')
  const before = existsSync(logFile) ? readFileSync(logFile, 'utf8').length : 0
  const stop = async () => { try { process.kill(-hub.pid!, 'SIGKILL') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e } await exited }
  try { await until('listening hub', 45_000, async () => (out + (existsSync(logFile) ? readFileSync(logFile, 'utf8').slice(before) : '')).includes('[kage] listening as '), log) } catch (e) { await stop(); throw e }
  const ownerKey = readFileSync(join(at.dir, 'owner.key'), 'utf8').trim()
  const bridge = appBridge({ port: 0, sock: join(at.dir, 'router.sock'), ownerKey, dist: join(at.home, 'dist'), files: join(at.dir, 'files'), code: 'test' })
  const port = await bridge.listening
  const minted = JSON.parse((await call(port, 'POST', '/mint', { authorization: `Bearer ${appToken(ownerKey)}` })).body) as { url: string }
  const cookie = String((await call(port, 'GET', new URL(minted.url).pathname + new URL(minted.url).search)).headers['set-cookie']).split(';')[0]!
  const get = async <T>(path: string) => JSON.parse((await call(port, 'GET', path, { cookie })).body) as T
  const act = async (name: string, body: object) => JSON.parse((await call(port, 'POST', `/api/act/${name}`, { cookie, 'content-type': 'application/json', origin: `http://127.0.0.1:${port}` }, JSON.stringify(body))).body) as Record<string, unknown>
  const replies = async (key = 'dm') => (await get<{ entries?: { kind: string; text: string }[] }>(`/api/chat?key=${encodeURIComponent(key)}`)).entries?.filter(e => e.kind === 'reply').map(e => e.text) ?? []
  const said = (text: string, ms = 30_000, key = 'dm') => until(`reply "${text}"`, ms, async () => (await replies(key)).some(r => r.includes(text)), log)
  const tell = async (text: string, answer: string) => { const got = await act('tell', { key: 'dm', text }); assert.ok(!got.refused, JSON.stringify(got)); await said(answer) }
  const cards = async () => (await get<{ rows: { id: string }[] }>('/api/cards')).rows
  const waiting = async () => (await get<{ rows: { thread: string; what?: string; text?: string }[] }>('/api/waiting')).rows
  return { get, act, tell, said, replies, cards, waiting, log, stop: async () => { bridge.close(); await stop() } }
}
