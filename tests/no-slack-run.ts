import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appBridge } from '../src/runtime/app-bridge.ts'
import { appToken } from '../src/runtime/owner-key.ts'
import { call } from '../src/runtime/tests/app-bridge-setup.ts'

const DOCTOR = new URL('../src/cli/doctor/run.ts', import.meta.url).pathname
const HUB = new URL('../hub.ts', import.meta.url).pathname
const FAKE_CLAUDE = new URL('./fake-claude.ts', import.meta.url).pathname

function workspace(refuse: () => string | undefined = () => undefined) {
  const calls: { method: string; form: URLSearchParams }[] = []
  let posts = 0
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', b => { body += b }).on('end', () => {
      const method = req.url!.split('/').at(-1)!.split('?')[0]!
      calls.push({ method, form: new URLSearchParams(body) })
      const person = req.headers.authorization?.includes('xoxp') ? 'U0OWNER001' : 'U0TESTBOT1'
      res.setHeader('content-type', 'application/json')
      if (method === refuse()) return void res.end(JSON.stringify({ ok: false, error: 'invalid_auth' }))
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

const base = { version: 1, autoUpdate: false, report: { enabled: false } }
const TOKENS = { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', signing: '0123456789abcdef0123456789abcdef', app: 'xapp-FAKE-app' }
const settings = (dir: string, config: object, slack?: object) => {
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ ...base, ...config }), { mode: 0o600 })
  if (slack) writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ slack }), { mode: 0o600 })
  else rmSync(join(dir, 'secrets.json'), { force: true })
}
const started = Date.now()
const step = (line: string) => console.log(`ok ${String(Math.round((Date.now() - started) / 1000)).padStart(3)}s  ${line}`)

type Hub = Awaited<ReturnType<typeof startHub>>
type At = ReturnType<typeof emptyInstall>

const openQuestion = (hub: Hub, where = 'Which colour?') => until(`open question ${where}`, 10_000, async () => JSON.stringify(await hub.waiting()).includes(where), hub.log)
const noQuestion = (hub: Hub) => until('answered question', 10_000, async () => !JSON.stringify(await hub.waiting()).includes('Which colour?'), hub.log)

async function denyCard(hub: Hub) {
  await hub.act('tell', { key: 'dm', text: 'PLEASE-CARD' })
  const [card] = await until('approval card', 30_000, async () => { const rows = await hub.cards(); return rows.length > 0 && rows }, hub.log)
  await hub.act('verdict', { id: card!.id, behavior: 'deny' })
  await hub.said('card answered deny')
}

const SIRI = { token: 'siri-FAKE-0123456789', port: 18797 }

async function askSiri(hub: Hub) {
  const notes = async () => JSON.stringify(await hub.get('/api/notes'))
  const before = await notes()
  const r = await fetch(`http://127.0.0.1:${SIRI.port}/ask`, { method: 'POST', headers: { authorization: `Bearer ${SIRI.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'say hi from siri' }) })
  const got = await r.json() as { state: string; say: string }
  assert.equal(r.status, 200, JSON.stringify(got))
  assert.ok(got.state === 'answered' && got.say.includes('echo: say hi from siri') && !got.say.includes('Slack'), JSON.stringify(got))
  const { rows } = await hub.get<{ rows: { key: string }[] }>('/api/threads')
  const chat = rows.find(t => t.key.startsWith('mac:'))
  assert.ok(chat, JSON.stringify(rows))
  assert.match(JSON.stringify(await hub.get(`/api/chat?key=${encodeURIComponent(chat.key)}`)), /echo: say hi from siri/)
  assert.equal(await notes(), before, 'no stray note')
  step('Siri gets its answer, and the answer is in an app chat')
}

async function withoutSlack(at: At, hub: Hub) {
  assert.match(hub.log(), /in the app, with no Slack/)
  step('the hub starts with no Slack token')
  const doctor = spawnSync(process.execPath, [DOCTOR], { env: at.env, encoding: 'utf8', timeout: 60_000 }).stdout
  assert.match(doctor, /Slack is not set up: Kage runs in the app/, doctor)
  assert.doesNotMatch(doctor, /FAIL[^\n]*(slack|token)/i, doctor)
  step('kage doctor reports no Slack or token failure')
  await hub.tell('say hello', 'echo: say hello')
  step('a message in the main chat gets an answer')
  await denyCard(hub)
  step('an approval card shows and a deny reaches the session')
  await askSiri(hub)
  await hub.tell('PLEASE-REMIND', 'reminder set')
  await hub.tell('PLEASE-ASK', 'Which colour')
  await openQuestion(hub)
  step('a reminder is set and a question is open')
  await hub.said('the reminder fired', 90_000)
  step('the reminder fired')
}

async function afterRestart(hub: Hub, before: string[]) {
  assert.deepEqual(await hub.replies(), before)
  await openQuestion(hub)
  step('after a restart the chat and the open question are still there')
}

async function withSlack(hub: Hub, kept: string[]) {
  assert.match(hub.log(), /over HTTP for .* U0OWNER001/)
  assert.deepEqual(await hub.replies(), kept)
  await openQuestion(hub, 'D0TESTDM1:')
  const moved = JSON.stringify(await hub.waiting())
  assert.ok(moved.includes('Which colour?') && !moved.includes('DKAGE:'), moved)
  step('Slack added: nothing is lost and the question moved to the real DM')
  await hub.tell('say with slack', 'echo: say with slack')
  await noQuestion(hub)
  await hub.tell('PLEASE-ASK', 'Which colour')
  await openQuestion(hub, 'D0TESTDM1:')
  step('with Slack the chat still answers and asks')
}

async function slackRemoved(hub: Hub, kept: number) {
  assert.match(hub.log(), /in the app, with no Slack/)
  assert.ok((await hub.replies()).length > kept)
  await openQuestion(hub)
  await hub.tell('say slack removed', 'echo: say slack removed')
  await noQuestion(hub)
  step('Slack removed: the chat and the question are still there and still work')
}

async function refusedAppToken(hub: Hub, slack: Awaited<ReturnType<typeof workspace>>) {
  const posted = () => slack.calls.filter(c => c.method === 'chat.postMessage').length
  const before = posted()
  assert.match(hub.log(), /in the app, with no Slack/, 'one decision: the hub runs local')
  const { rows } = await hub.get<{ rows: { name: string; state: string }[] }>('/api/connectors')
  const row = rows.find(r => r.name === 'slack')!
  assert.ok(row.state !== 'on' && JSON.stringify(row).includes('invalid_auth'), JSON.stringify(row))
  await denyCard(hub)
  assert.equal(posted(), before, 'nothing for the owner goes to the refused Slack')
  step('a refused app token shows in the app, and cards stay in the app')
}

async function toldOnce(hub: Hub) {
  const notes = JSON.stringify(await hub.get('/api/notes'))
  assert.equal(notes.split('Slack is set up but not connected').length - 1, 1, notes)
  step('after three starts the owner was told once')
}

const at = emptyInstall()
let refused: string | undefined
const slack = await workspace(() => refused)
let hub: Hub | undefined
const restart = async (extra: Record<string, string> = {}) => { await hub?.stop(); hub = undefined; return hub = await startHub(at, extra) }
try {
  writeFileSync(join(at.dir, 'config.json'), JSON.stringify({ ...base, connectors: { siri: { port: SIRI.port } } }), { mode: 0o600 })
  writeFileSync(join(at.dir, 'secrets.json'), JSON.stringify({ siriToken: SIRI.token }), { mode: 0o600 })
  await withoutSlack(at, await restart())
  const before = await hub!.replies()
  await afterRestart(await restart(), before)
  settings(at.dir, { slack: { transport: 'http' } }, TOKENS)
  await withSlack(await restart({ KAGE_SLACK_API: slack.url }), before)
  const kept = before.length
  settings(at.dir, {})
  await slackRemoved(await restart(), kept)
  refused = 'apps.connections.open'
  settings(at.dir, { slack: { transport: 'socket' } }, TOKENS)
  await refusedAppToken(await restart({ KAGE_SLACK_API: slack.url }), slack)
  await restart({ KAGE_SLACK_API: slack.url })
  await toldOnce(await restart({ KAGE_SLACK_API: slack.url }))
  console.log(`all steps passed in ${Math.round((Date.now() - started) / 1000)}s`)
} finally {
  await hub?.stop()
  slack.close()
  rmSync(at.home, { recursive: true, force: true })
}
