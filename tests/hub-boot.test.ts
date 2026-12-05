import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
