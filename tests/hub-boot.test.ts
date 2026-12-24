import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROUTER = new URL('../src/hub/router.ts', import.meta.url).pathname

function sayHello(req: IncomingMessage, socket: Duplex) {
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  const hello = Buffer.from(JSON.stringify({ type: 'hello', num_connections: 1 }))
  socket.on('error', () => socket.destroy())
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  socket.write(Buffer.concat([Buffer.from([0x81, hello.length]), hello]))
}

function fakeSlack() {
  const calls: string[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', b => { body += b }).on('end', () => {
      calls.push(req.url ?? '')
      res.setHeader('content-type', 'application/json')
      const wants = req.url?.endsWith('/apps.connections.open') ? 'Bearer xapp-' : 'Bearer xox'
      if (new URLSearchParams(body).has('token') || !req.headers.authorization?.startsWith(wants)) return void res.end(JSON.stringify({ ok: false, error: 'invalid_auth' }))
      if (wants === 'Bearer xapp-') return void res.end(JSON.stringify({ ok: true, url: `ws://${req.headers.host}/socket` }))
      res.end(JSON.stringify({ ok: true, user_id: 'U0TESTBOT1', user: 'kage', team_id: 'T0TEST1', channel: { id: 'D0TESTDM1' }, members: [], messages: [], channels: [] }))
    })
  })
  server.on('upgrade', sayHello)
  return new Promise<{ url: string; calls: string[]; close: () => void }>(ok => server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number }
    ok({ url: `http://127.0.0.1:${port}/api`, calls, close: () => { server.closeAllConnections(); server.close() } })
  }))
}

type Transport = 'http' | 'socket'

function homeWithSettings(transport: Transport) {
  const home = mkdtempSync(join(tmpdir(), 'kage-boot-'))
  const dir = join(home, '.config', 'kage')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, slack: { transport }, autoUpdate: false, report: { enabled: false } }))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ slack: { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', app: 'xapp-FAKE-app', signing: '0123456789abcdef0123456789abcdef' } }))
  for (const f of ['config.json', 'secrets.json']) chmodSync(join(dir, f), 0o600)
  mkdirSync(join(home, 'tmux'))
  return home
}

async function boots(transport: Transport, over: RegExp) {
  const slack = await fakeSlack(), home = homeWithSettings(transport)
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
    assert.match(out, over)
    assert.doesNotMatch(out, /Slack is off/)
    assert.doesNotMatch(out, /\[kage\] (crashed|unhandled)/)
    assert.ok(slack.calls.some(c => c.startsWith('/api/auth.test')), 'the Slack clients use KAGE_SLACK_API')
  } finally {
    slack.close()
    rmSync(home, { recursive: true, force: true })
  }
}

test('the hub wires every part and listens, on a fake Slack in a throwaway home', { timeout: 60_000 }, () => boots('http', /listening as kage \(@kage\) over HTTP/))

test('over Socket Mode the hub starts on a Slack that takes each token only the way the real one does', { timeout: 60_000 }, () => boots('socket', /listening as kage \(@kage\) over Socket Mode/))
