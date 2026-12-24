import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appBridge } from '../src/runtime/app-bridge.ts'
import { appToken } from '../src/runtime/owner-key.ts'
import { call } from '../src/runtime/tests/app-bridge-setup.ts'

const ROUTER = new URL('../src/hub/router.ts', import.meta.url).pathname

function fakeSlack() {
  const calls: string[] = []
  const server = createServer((req, res) => {
    req.resume().on('end', () => {
      calls.push(req.url ?? '')
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ ok: true, user_id: 'U0TESTBOT1', user: 'kage', team_id: 'T0TEST1', channel: { id: 'D0TESTDM1' }, members: [], messages: [], channels: [] }))
    })
  })
  return new Promise<{ url: string; calls: string[]; close: () => void }>(ok => server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number }
    ok({ url: `http://127.0.0.1:${port}/api`, calls, close: () => server.close() })
  }))
}

function homeWithSettings() {
  const home = mkdtempSync(join(tmpdir(), 'kage-boot-'))
  const dir = join(home, '.config', 'kage')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, slack: { transport: 'http' }, autoUpdate: false, report: { enabled: false } }))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ slack: { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', signing: '0123456789abcdef0123456789abcdef' } }))
  for (const f of ['config.json', 'secrets.json']) chmodSync(join(dir, f), 0o600)
  mkdirSync(join(home, 'tmux'))
  return home
}

test('the hub wires every part and listens, on a fake Slack in a throwaway home', { timeout: 60_000 }, async () => {
  const slack = await fakeSlack(), home = homeWithSettings()
  try {
    const hub = spawn(process.execPath, [ROUTER], {
      cwd: home, detached: true,
      env: { PATH: process.env.PATH, HOME: home, TMUX_TMPDIR: join(home, 'tmux'), KAGE_SLACK_API: slack.url, KAGE_CLAUDE: '/bin/false', KAGE_TELEMETRY: 'off' },
    })
    let out = ''
    const exited = new Promise(ok => hub.on('exit', ok))
    hub.stderr.on('data', b => { out += b })
    hub.stdout.on('data', b => { out += b })
    const listening = await new Promise<boolean>(ok => {
      const timer = setTimeout(() => ok(false), 45_000)
      hub.stderr.on('data', () => { if (out.includes('[kage] listening as ')) { clearTimeout(timer); ok(true) } })
      hub.on('exit', () => { clearTimeout(timer); ok(false) })
    })
    try { process.kill(-hub.pid!, 'SIGKILL') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
    await exited
    assert.ok(listening, /EADDRINUSE[^\n]*8796/.test(out) ? 'port 8796 is taken, likely by a Kage running over HTTP: stop it, then run this test again' : out)
    assert.match(out, /listening as kage \(@kage\) over HTTP/)
    assert.doesNotMatch(out, /\[kage\] (crashed|unhandled)/)
    assert.ok(slack.calls.some(c => c.startsWith('/api/auth.test')), 'the Slack clients use KAGE_SLACK_API')
  } finally {
    slack.close()
    rmSync(home, { recursive: true, force: true })
  }
})

const DOCTOR = new URL('../src/cli/doctor/run.ts', import.meta.url).pathname
const HUB = new URL('../hub.ts', import.meta.url).pathname
const FAKE_CLAUDE = new URL('./fake-claude.ts', import.meta.url).pathname

function workspace() {
  const calls: { method: string; form: URLSearchParams }[] = []
  let posts = 0
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', b => { body += b }).on('end', () => {
      const method = req.url!.split('/').at(-1)!.split('?')[0]!
      calls.push({ method, form: new URLSearchParams(body) })
      const person = req.headers.authorization?.includes('xoxp') ? 'U0OWNER001' : 'U0TESTBOT1'
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ ok: true, user_id: person, user: 'kage', team_id: 'T0TEST1', channel: { id: 'D0TESTDM1' }, ts: `1700000000.${String(++posts).padStart(6, '0')}`, permalink: 'https://x.slack.com/archives/D0TESTDM1/p1', members: [], messages: [], channels: [] }))
    })
  })
  return new Promise<{ url: string; calls: typeof calls; close: () => void }>(ok => server.listen(0, '127.0.0.1', () => {
    ok({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}/api`, calls, close: () => { server.closeAllConnections(); server.close() } })
  }))
}

function emptyInstall() {
  const home = mkdtempSync(join(tmpdir(), 'kage-local-'))
  const dir = join(home, '.config', 'kage'), bin = join(home, 'bin')
  for (const d of [dir, bin, join(home, 'tmux'), join(home, 'dist')]) mkdirSync(d, { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, autoUpdate: false, report: { enabled: false } }))
  chmodSync(join(dir, 'config.json'), 0o600)
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec '${process.execPath}' '${FAKE_CLAUDE}' "$@"\n`, { mode: 0o755 })
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, TMUX_TMPDIR: join(home, 'tmux'), KAGE_ENV: join(dir, 'env'), KAGE_TELEMETRY: 'off' }
  return { home, dir, env }
}

async function until<T>(what: string, ms: number, look: () => Promise<T | undefined | false>, log: () => string): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const got = await look()
    if (got) return got
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error(`no ${what}\n${log().slice(-6000)}`)
}

async function startHub(at: ReturnType<typeof emptyInstall>, extra: Record<string, string> = {}) {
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
  const replies = async () => (await get<{ entries?: { kind: string; text: string }[] }>('/api/chat?key=dm')).entries?.filter(e => e.kind === 'reply').map(e => e.text) ?? []
  const said = (text: string, ms = 30_000) => until(`reply "${text}"`, ms, async () => (await replies()).some(r => r.includes(text)), log)
  const tell = async (text: string, answer: string) => { const got = await act('tell', { key: 'dm', text }); assert.ok(!got.refused, JSON.stringify(got)); await said(answer) }
  const cards = async () => (await get<{ rows: { id: string }[] }>('/api/cards')).rows
  const waiting = async () => (await get<{ rows: { thread: string; what?: string; text?: string }[] }>('/api/waiting')).rows
  return { get, act, tell, said, replies, cards, waiting, log, stop: async () => { bridge.close(); await stop() } }
}

test('with no Slack the real hub answers in the app, and adding Slack later loses nothing', { timeout: 400_000 }, async () => {
  const at = emptyInstall(), slack = await workspace()
  let hub: Awaited<ReturnType<typeof startHub>> | undefined
  try {
    hub = await startHub(at)
    assert.match(hub.log(), /in the app, with no Slack/)
    await hub.tell('say hello', 'echo: say hello')
    const doctor = spawnSync(process.execPath, [DOCTOR], { env: at.env, encoding: 'utf8', timeout: 60_000 }).stdout
    assert.match(doctor, /Slack is not set up: Kage runs in the app/, doctor)
    assert.doesNotMatch(doctor, /FAIL[^\n]*(slack|token)/i, doctor)

    await hub.act('tell', { key: 'dm', text: 'PLEASE-CARD' })
    const [card] = await until('approval card', 30_000, async () => { const rows = await hub!.cards(); return rows.length > 0 && rows }, hub.log)
    await hub.act('verdict', { id: card!.id, behavior: 'deny' })
    await hub.said('card answered deny')

    await hub.tell('PLEASE-REMIND', 'reminder set')
    await hub.said('the reminder fired', 150_000).catch(async e => { throw new Error(`${(e as Error).message}\n${JSON.stringify(await hub!.get('/api/jobs'))}`) })

    await hub.tell('PLEASE-ASK', 'Which colour')
    await until('open question', 10_000, async () => JSON.stringify(await hub!.waiting()).includes('Which colour?'), hub.log)
    const before = await hub.replies()

    await hub.stop()
    hub = await startHub(at)
    assert.deepEqual(await hub.replies(), before)
    assert.ok(JSON.stringify(await hub.waiting()).includes('Which colour?'))
    const kept = await hub.replies()

    await hub.stop()
    writeFileSync(join(at.dir, 'config.json'), JSON.stringify({ version: 1, autoUpdate: false, report: { enabled: false }, slack: { transport: 'http' } }))
    writeFileSync(join(at.dir, 'secrets.json'), JSON.stringify({ slack: { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', signing: '0123456789abcdef0123456789abcdef' } }), { mode: 0o600 })
    hub = await startHub(at, { KAGE_SLACK_API: slack.url })
    assert.match(hub.log(), /over HTTP for .* U0OWNER001/)
    assert.deepEqual(await hub.replies(), kept)
    const moved = JSON.stringify(await hub.waiting())
    assert.ok(moved.includes('Which colour?') && moved.includes('D0TESTDM1:') && !moved.includes('DKAGE:'), moved)
    await hub.tell('say with slack', 'echo: say with slack')
    await until('answered question', 10_000, async () => !JSON.stringify(await hub!.waiting()).includes('Which colour?'), hub.log)
    await hub.tell('PLEASE-ASK', 'Which colour')
    await until('question under the real DM', 10_000, async () => JSON.stringify(await hub!.waiting()).includes('D0TESTDM1:'), hub.log)

    await hub.stop()
    rmSync(join(at.dir, 'secrets.json'))
    hub = await startHub(at)
    assert.match(hub.log(), /in the app, with no Slack/)
    assert.ok((await hub.replies()).length > kept.length)
    assert.ok(JSON.stringify(await hub.waiting()).includes('Which colour?'))
    await hub.tell('say slack removed', 'echo: say slack removed')
    await until('answered question', 10_000, async () => !JSON.stringify(await hub!.waiting()).includes('Which colour?'), hub.log)
  } finally {
    await hub?.stop()
    slack.close()
    rmSync(at.home, { recursive: true, force: true })
  }
})
