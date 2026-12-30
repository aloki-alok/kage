import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { openLedgers } from '../src/runtime/ledger.ts'
import { openWaiting } from '../src/core/ledgers.ts'
import { openStore, pausedJobsIn } from '../src/runtime/store.ts'

const ROUTER = new URL('../src/hub/router.ts', import.meta.url).pathname
const SCHEDULE = new URL('../src/cli/schedule.ts', import.meta.url).pathname

function fakeSlack() {
  const posts: string[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', b => { body += b }).on('end', () => {
      if (req.url?.endsWith('/chat.postMessage')) posts.push(new URLSearchParams(body).get('text') ?? body)
      res.setHeader('content-type', 'application/json')
      if (req.url?.endsWith('/apps.connections.open')) return void res.end(JSON.stringify({ ok: true, url: `ws://${req.headers.host}/socket` }))
      res.end(JSON.stringify({ ok: true, ts: '1.1', user_id: 'U0TESTBOT1', user: 'kage', team_id: 'T0TEST1', channel: { id: 'D0TESTDM1' }, members: [], messages: [], channels: [] }))
    })
  })
  server.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    const hello = Buffer.from(JSON.stringify({ type: 'hello', num_connections: 1 }))
    socket.on('error', () => socket.destroy())
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    socket.write(Buffer.concat([Buffer.from([0x81, hello.length]), hello]))
  })
  return new Promise<{ url: string; posts: string[]; close: () => void }>(ok => server.listen(0, '127.0.0.1', () => {
    ok({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}/api`, posts, close: () => { server.closeAllConnections(); server.close() } })
  }))
}

function seededHome() {
  const home = mkdtempSync(join(tmpdir(), 'kage-watch-wiring-'))
  const dir = join(home, '.config', 'kage')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, slack: { transport: 'socket' }, autoUpdate: false, report: { enabled: false } }))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ slack: { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', app: 'xapp-FAKE-app', signing: '0123456789abcdef0123456789abcdef' } }))
  for (const f of ['config.json', 'secrets.json']) chmodSync(join(dir, f), 0o600)
  mkdirSync(join(home, 'tmux'))
  const db = join(dir, 'kage.db'), store = openStore(db)
  store.seen('dm', { connector: 'slack', chat: 'D0TESTDM1', thread: '', kind: 'dm' }, 'your DM', Date.now())
  const script = join(home, 'check.sh')
  writeFileSync(script, 'echo edited\n')
  store.seen('C0TEST1:1.1', { connector: 'slack', chat: 'C0TEST1', thread: '1.1', kind: 'channel' }, '#ops', Date.now())
  for (const [id, key] of [['broken', 'C0TEST1:1.1'], ['mine', 'dm']] as const)
    store.addSchedule({ id, key, cron: '0 0 1 1 *', prompt: `check ${id}`, recurring: true, created: Date.now(), lastFired: Date.now(), fromOwner: true, trigger: { kind: 'probe', probe: { command: `sh ${script}`, pins: { [script]: 'x' }, ignore: [], reads: [], writes: [] } } }, { fails: 0, refused: 'changed or missing', dead: { since: 0 } })
  return { home, db }
}

test('the hub pauses a channel job that cannot run and its steps bring it back, and asks about the edited script of an own check without pausing it', { timeout: 150_000 }, async () => {
  const slack = await fakeSlack(), { home, db } = seededHome()
  const hub = spawn(process.execPath, [ROUTER], {
    cwd: home, detached: true,
    env: { PATH: process.env.PATH, HOME: home, TMUX_TMPDIR: join(home, 'tmux'), KAGE_SLACK_API: slack.url, KAGE_CLAUDE: '/bin/false', KAGE_TELEMETRY: 'off' },
  })
  let out = ''
  hub.stderr.on('data', b => { out += b })
  hub.stdout.on('data', b => { out += b })
  const exited = new Promise(ok => hub.on('exit', ok))
  const told = () => slack.posts.find(p => p.startsWith('Job broken is paused:'))
  const paused = () => pausedJobsIn(db).map(s => s.id)
  const asks = () => openWaiting(openLedgers(join(home, '.config', 'kage')).text('waiting')).filter(i => i.what === 'Bring back “check broken”? (job broken)')
  const scriptAsks = () => openWaiting(openLedgers(join(home, '.config', 'kage')).text('waiting')).filter(i => i.what.endsWith('(job mine)'))
  const until = async (done: () => unknown) => { for (const end = Date.now() + 70_000; Date.now() < end && !done();) await sleep(500) }
  const kage = (...args: string[]) => new Promise<string>(ok => execFile(process.execPath, [SCHEDULE, ...args], { env: { PATH: process.env.PATH, HOME: home, KAGE_TELEMETRY: 'off', NODE_NO_WARNINGS: '1' } }, (_e, stdout, stderr) => ok(stdout + stderr)))
  try {
    await until(() => told() && paused().length && scriptAsks().length)
    assert.ok(told(), `no pause message. Posted: ${JSON.stringify(slack.posts)}\n${out.slice(-2000)}`)
    assert.deepEqual([paused(), asks().length], [['broken'], 1])
    assert.deepEqual([slack.posts.filter(p => p.startsWith('A check stopped because its script was edited: “check mine”')).length, scriptAsks().map(i => i.options)], [1, [['Let it run', 'Remove the check']]])
    const command = /--probe '([^']+)'/.exec(told()!)![1]!
    assert.equal(await kage('resume', 'broken'), 'Resumed broken.\n')
    assert.equal(asks().length, 0, 'the waiting item is closed')
    assert.equal(await kage('tune', 'broken', '--probe', command), 'Tuned broken.\n')
    assert.deepEqual([paused(), openStore(db).jobState('broken')], [[], { fails: 0 }])
    assert.ok(openStore(db).jobState('mine').refused, 'the edited check stays off until the owner answers')
  } finally {
    try { process.kill(-hub.pid!, 'SIGKILL') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
    await exited
    slack.close()
    rmSync(home, { recursive: true, force: true })
  }
})
