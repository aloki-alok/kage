import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const REPO = join(import.meta.dirname, '..')
const exe = (path: string, text: string) => { writeFileSync(path, text); chmodSync(path, 0o755) }

function world() {
  const root = mkdtempSync(join(tmpdir(), 'kage-setup-'))
  const dir = join(root, 'code'), conf = join(root, 'conf'), bin = join(root, 'bin'), home = join(root, 'home')
  for (const d of [dir, conf, bin, home, join(dir, 'src', 'cli'), join(dir, 'src', 'core')]) mkdirSync(d, { recursive: true })
  copyFileSync(join(REPO, 'setup.sh'), join(dir, 'setup.sh'))
  for (const f of ['manifest.ts', 'config.ts', 'home.ts', 'update.ts', 'voice.ts', 'output.ts', 'setup-flow.ts', 'skill.ts']) copyFileSync(join(REPO, 'src', 'cli', f), join(dir, 'src', 'cli', f))
  mkdirSync(join(dir, 'src', 'runtime'), { recursive: true })
  for (const f of ['config-files.ts', 'tailscale.ts', 'hub-client.ts', 'sqlite.ts', 'owner-key.ts', 'self-update.ts', 'claude-login.ts', 'claude-bin.ts', 'slack-scopes.ts', 'terminal-secret.ts']) copyFileSync(join(REPO, 'src', 'runtime', f), join(dir, 'src', 'runtime', f))
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'))
  for (const f of readdirSync(join(REPO, 'src', 'core')).filter(f => f.endsWith('.ts'))) cpSync(join(REPO, 'src', 'core', f), join(dir, 'src', 'core', f))
  cpSync(join(REPO, 'agent-skills'), join(dir, 'agent-skills'), { recursive: true })
  const env = join(conf, 'env')
  exe(join(dir, 'service.sh'), `#!/usr/bin/env bash
case "$1" in
  installed) [[ -f "${root}/service-on" ]] ;;
  on|start) touch "${root}/service-on"; sleep 30 >/dev/null 2>&1 & pid=$!
    [[ -n "\${FAKE_NO_CONNECT:-}" ]] || echo "\${FAKE_STATE:-connected} 2026-11-14T00:00:00Z pid $pid as @kagetest" > "${conf}/status" ;;
  running) [[ -f "${root}/service-on" ]] ;;
  kind) echo none ;;
esac
`)
  exe(join(bin, 'curl'), '#!/bin/sh\ncat >/dev/null\necho \'{"ok":true,"user_id":"UTEST1"}\'\n')
  exe(join(bin, 'claude'), '#!/bin/sh\n[ "$1" = auth ] && { echo "${FAKE_CLAUDE_STATUS:-}"; case "${FAKE_CLAUDE_STATUS:-}" in *\\"loggedIn\\":false*) exit 1 ;; esac; exit 0; }\necho 1.0.0\n')
  for (const b of ['open', 'xdg-open']) exe(join(bin, b), '#!/bin/sh\nexit 0\n')
  const run = (args: string[], stdin: string, extra: Record<string, string> = {}) => new Promise<{ code: number; out: string }>(res => {
    const p = execFile('/bin/bash', [join(dir, 'setup.sh'), ...args], {
      env: { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, KAGE_ENV: env, KAGE_SETUP_WAIT: '4', ...extra },
    }, (e, stdout, stderr) => res({ code: e ? Number(e.code ?? 1) : 0, out: stdout + stderr }))
    p.stdin!.end(stdin)
  })
  return { root, dir, conf, home, env, run }
}

const ANSWERS = 'kagetest\n\nxapp-TEST xoxp-TEST xoxb-TEST\n'

describe('kage setup ends with Kage running and connected, not with a list of steps left to do', () => {
  test('after the tokens it starts the service, waits for Slack, and says to tag the name', async () => {
    const w = world()
    const r = await w.run(['setup'], ANSWERS)
    assert.equal(r.code, 0, r.out)
    assert.ok(existsSync(join(w.root, 'service-on')), 'the service was turned on')
    assert.match(r.out, /Connected to Slack\. Tag @kagetest in any thread to try it\./)
  })
  test('bare kage on a machine with no settings runs the same setup', async () => {
    const w = world()
    const r = await w.run([], ANSWERS)
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /Connected to Slack\. Tag @kagetest in any thread to try it\./)
  })
  test('with Slack set to HTTP, it takes the signing secret in place of the app token', async () => {
    const w = world()
    writeFileSync(join(w.conf, 'config.json'), JSON.stringify({ version: 1, slack: { transport: 'http', publicUrl: 'https://hub.example.test/slack' } }))
    const sig = '0123456789abcdef0123456789abcdef'
    const r = await w.run(['setup'], `kagetest\n\n${sig} xoxp-TEST xoxb-TEST\n`)
    assert.equal(r.code, 0, r.out)
    assert.deepEqual(JSON.parse(readFileSync(join(w.conf, 'secrets.json'), 'utf8')).slack, { user: 'xoxp-TEST', bot: 'xoxb-TEST', signing: sig })
    assert.match(r.out, /Connected to Slack\. Tag @kagetest/)
  })
  test('setup teaches the coding agents it finds to hand work to Kage, names them, and says how to undo it', async () => {
    const w = world()
    for (const d of ['.claude', '.codex']) mkdirSync(join(w.home, d))
    const r = await w.run(['setup'], 'kagetest\ns\n', { FAKE_STATE: 'local' })
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /Agents\s+Claude Code and Codex can hand me work/)
    assert.match(r.out, /kage skill off/)
    for (const at of ['.claude', '.agents']) assert.ok(existsSync(join(w.home, at, 'skills/use-kage/SKILL.md')), at)
  })
  test('setup goes on when a skill of the same name is yours, and says it left that one', async () => {
    const w = world()
    mkdirSync(join(w.home, '.claude/skills/use-kage'), { recursive: true })
    const r = await w.run(['setup'], 'kagetest\ns\n', { FAKE_STATE: 'local' })
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /use-kage is not from Kage, so I left it/)
    assert.match(r.out, /I am running/)
  })
  test('with no coding agent on the computer, setup says nothing about agents', async () => {
    const r = await world().run(['setup'], 'kagetest\ns\n', { FAKE_STATE: 'local' })
    assert.equal(r.code, 0, r.out)
    assert.doesNotMatch(r.out, /Agents|coding agent/)
  })
  test('setup on a Kage that already runs teaches the agents too', async () => {
    const w = world()
    mkdirSync(join(w.home, '.claude'))
    writeFileSync(join(w.conf, 'status'), `connected x pid ${process.pid} as @kage\n`)
    const r = await w.run(['setup'], '')
    assert.match(r.out, /Agents\s+Claude Code can hand me work/)
  })
  test('s skips Slack: it saves the name, starts Kage and sends the person to the app', async () => {
    const w = world()
    const r = await w.run(['setup'], 'kagetest\ns\n', { FAKE_STATE: 'local' })
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /I am running\. Open the app to talk to me: kage app/)
    assert.equal(JSON.parse(readFileSync(join(w.conf, 'config.json'), 'utf8')).name, 'kagetest')
    assert.ok(!existsSync(join(w.conf, 'secrets.json')))
  })
  test('with Slack already connected, setup stops before the Slack step, so s cannot be pressed', async () => {
    const w = world()
    writeFileSync(join(w.conf, 'status'), `connected x pid ${process.pid} as @kage\n`)
    const r = await w.run(['setup'], 'kagetest\ns\n')
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /Kage is set up and connected to Slack/)
    assert.doesNotMatch(r.out, /skips Slack/)
    assert.match(r.out, /kage slack save {2,}change the Slack tokens/)
  })
  test('s with Slack tokens already saved keeps them and says Kage is connected, not that it failed to start', async () => {
    const w = world()
    writeFileSync(join(w.conf, 'config.json'), JSON.stringify({ version: 1 }))
    writeFileSync(join(w.conf, 'secrets.json'), JSON.stringify({ slack: { app: 'xapp-TEST', user: 'xoxp-TEST', bot: 'xoxb-TEST' } }))
    const r = await w.run(['setup'], 'kagetest\ns\n')
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /I am running, with the Slack you saved before\./)
  })
  test('if Slack does not connect in time, it exits non-zero and points at kage doctor', async () => {
    const w = world()
    const r = await w.run(['setup'], ANSWERS, { FAKE_NO_CONNECT: '1' })
    assert.notEqual(r.code, 0)
    assert.match(r.out, /kage doctor/)
  })
})

describe('kage setup checks the Claude login Kage will run on', () => {
  test('signed out, it names the two commands that give Kage its own login', async () => {
    const r = await world().run(['setup'], ANSWERS, { FAKE_CLAUDE_STATUS: '{"loggedIn":false}' })
    assert.match(r.out, /Claude Code is signed out, so Kage cannot work\. Run claude setup-token, then kage login/)
  })
  test('signed in with claude auth login, it shows the day that login ends', async () => {
    const r = await world().run(['setup'], ANSWERS, { FAKE_CLAUDE_STATUS: '{"loggedIn":true,"loginExpiresAt":"2099-01-08T16:36:45.991Z"}' })
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /Claude +your Claude login ends on 2099-01-08/)
  })
  test('kage login saves the token and the day it was saved, both private, and never prints the token', async () => {
    const w = world()
    const r = await w.run(['login'], 'sk-ant-oatTEST123\n')
    assert.equal(r.code, 0, r.out)
    assert.equal(JSON.parse(readFileSync(join(w.conf, 'secrets.json'), 'utf8')).claudeToken, 'sk-ant-oatTEST123')
    for (const f of ['secrets.json', 'claude-token-saved']) assert.equal(statSync(join(w.conf, f)).mode & 0o777, 0o600, f)
    assert.ok(!r.out.includes('sk-ant-oatTEST123'), 'no token in the output')
  })
  test('pasting the same token again keeps the day it was first saved, and a new token starts a new year', async () => {
    const w = world(), saved = join(w.conf, 'claude-token-saved'), old = '2024-01-01T00:00:00.000Z'
    assert.equal((await w.run(['login'], 'sk-ant-oatTEST123\n')).code, 0)
    writeFileSync(saved, old)
    assert.equal((await w.run(['login'], 'sk-ant-oatTEST123\n')).code, 0)
    assert.equal(readFileSync(saved, 'utf8'), old)
    assert.equal((await w.run(['login'], 'sk-ant-oatTEST456\n')).code, 0)
    assert.notEqual(readFileSync(saved, 'utf8'), old)
  })

  test('pasting the same token again dates a token whose saved day is missing or unreadable', async () => {
    const w = world(), saved = join(w.conf, 'claude-token-saved')
    assert.equal((await w.run(['login'], 'sk-ant-oatTEST123\n')).code, 0)
    rmSync(saved)
    assert.equal((await w.run(['login'], 'sk-ant-oatTEST123\n')).code, 0)
    assert.ok(existsSync(saved))
    writeFileSync(saved, 'not a day')
    assert.equal((await w.run(['login'], 'sk-ant-oatTEST123\n')).code, 0)
    assert.ok(!Number.isNaN(Date.parse(readFileSync(saved, 'utf8'))))
  })
})

describe('kage save writes the tokens to secrets.json, private, and keeps the other settings', () => {
  test('tokens replace the old ones; the name is set; other settings stay; both files are 600', async () => {
    const w = world()
    writeFileSync(w.env, 'KAGE_NAME=old\nSLACK_BOT_TOKEN=xoxb-OLD\nKAGE_TEAMMATES=UTEST2\n', { mode: 0o644 })
    const r = await w.run(['slack', 'save', 'kagetest'], 'xapp-TEST xoxp-TEST xoxb-TEST\n')
    assert.equal(r.code, 0, r.out)
    const secrets = JSON.parse(readFileSync(join(w.conf, 'secrets.json'), 'utf8'))
    assert.deepEqual(secrets.slack, { app: 'xapp-TEST', user: 'xoxp-TEST', bot: 'xoxb-TEST' })
    const config = JSON.parse(readFileSync(join(w.conf, 'config.json'), 'utf8'))
    assert.equal(config.name, 'kagetest')
    assert.deepEqual(config.people.teammates, [{ user: 'UTEST2' }])
    for (const f of ['config.json', 'secrets.json']) assert.equal(statSync(join(w.conf, f)).mode & 0o777, 0o600, f)
    assert.ok(!r.out.includes('xoxp-TEST'), 'no token in the output')
    assert.deepEqual(readdirSync(w.conf).filter(f => !f.startsWith('env.imported-') && !['config.json', 'secrets.json'].includes(f)), [], 'no temp file left behind')
  })
  test('on a new machine it creates both files from nothing', async () => {
    const w = world()
    const r = await w.run(['slack', 'save', 'kagetest'], 'xapp-TEST xoxp-TEST xoxb-TEST\n')
    assert.equal(r.code, 0, r.out)
    assert.equal(JSON.parse(readFileSync(join(w.conf, 'config.json'), 'utf8')).name, 'kagetest')
  })
})

async function updateWorld(lockChanges: boolean, hubUp = true, cutOff = false) {
  const w = world()
  const ops = join(w.root, 'ops')
  writeFileSync(join(w.dir, 'src', 'cli', 'quiet.ts'), `import { appendFileSync } from 'node:fs'\nappendFileSync(${JSON.stringify(ops)}, 'drain\\n')\n`)
  exe(join(w.dir, 'service.sh'), `#!/usr/bin/env bash
case "$1" in
  installed) true ;;
  running) [[ -f "${w.root}/hub-up" ]] ;;
  stop) rm -f "${w.root}/hub-up"; echo stop >> "${ops}" ;;
  start) touch "${w.root}/hub-up"; echo start >> "${ops}" ;;
  restart) echo restart >> "${ops}" ;;
esac
`)
  exe(join(w.root, 'bin', 'npm'), `#!/bin/sh\necho "npm $1 hub=$([ -f "${w.root}/hub-up" ] && echo up || echo down)" >> "${ops}"\n`)
  exe(join(w.root, 'bin', 'node'), `#!/bin/sh\n[ "$(git -C "${w.dir}" log -1 --format=%s)" = two ] && echo "node after merge" >> "${ops}"\nexec "${process.execPath}" "$@"\n`)
  writeFileSync(join(w.dir, 'package-lock.json'), '{"version":"1"}\n')
  writeFileSync(join(w.dir, '.gitignore'), 'node_modules\n')
  await git(w.dir, 'init', '-q', '-b', 'main'); await git(w.dir, 'add', '-A'); await git(w.dir, 'commit', '-qm', 'one')
  const origin = join(w.root, 'origin.git'), other = join(w.root, 'other')
  await git(w.root, 'clone', '-q', '--bare', w.dir, origin); await git(w.dir, 'remote', 'add', 'origin', origin); await git(w.dir, 'fetch', '-q', 'origin')
  await git(w.root, 'clone', '-q', origin, other)
  writeFileSync(join(other, lockChanges ? 'package-lock.json' : 'README.md'), '{"version":"2"}\n')
  await git(other, 'add', '-A'); await git(other, 'commit', '-qm', 'two'); await git(other, 'push', '-q', 'origin', 'main')
  if (hubUp) touch(join(w.root, 'hub-up'))
  if (cutOff) {
    rmSync(join(w.dir, 'node_modules')); mkdirSync(join(w.dir, 'node_modules'))
    exe(join(w.root, 'bin', 'npm'), `#!/bin/sh\necho "npm $1" >> "${ops}"\nrmdir node_modules && ln -s "${join(REPO, 'node_modules')}" node_modules\n`)
  }
  const r = await w.run(['update'], '')
  return { r, ops: existsSync(ops) ? readFileSync(ops, 'utf8').trim().split('\n').filter(Boolean) : [] }
}
const git = (cwd: string, ...a: string[]) => new Promise<void>((res, rej) => execFile('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } }, e => e ? rej(e) : res()))
const touch = (f: string) => writeFileSync(f, '')

describe('kage update moves the code and leaves the restart to the hub', () => {
  test('with the hub up and a changed lockfile, it holds no message and runs no npm', async () => {
    const { r, ops } = await updateWorld(true)
    assert.equal(r.code, 0, r.out)
    assert.deepEqual(ops, [], r.out)
    assert.match(r.out, /I'll switch over when I'm not in the middle of anything, after I install what it needs\./)
  })
  test('with the hub up and the same lockfile, it holds no message and restarts nothing', async () => {
    const { r, ops } = await updateWorld(false)
    assert.equal(r.code, 0, r.out)
    assert.deepEqual(ops, [], r.out)
  })
  test('after an install that was cut off, one update puts the packages back, with the hub up or down', async () => {
    for (const hubUp of [true, false]) {
      const { r, ops } = await updateWorld(false, hubUp, true)
      assert.equal(r.code, 0, r.out)
      assert.equal(ops.filter(o => o === 'npm ci').length, 1, r.out)
    }
  })
  test('with the hub down, it installs the new packages itself', async () => {
    const { r, ops } = await updateWorld(true, false)
    assert.equal(r.code, 0, r.out)
    assert.deepEqual(ops, ['npm ci hub=down'], r.out)
  })
})

describe('kage update says what is new in plain words', () => {
  test('feat and fix commits become two short lists; type, scope and PR number go', async () => {
    const w = world()
    const origin = join(w.root, 'origin.git'), other = join(w.root, 'other')
    await git(w.dir, 'init', '-q', '-b', 'main')
    await git(w.dir, 'add', '-A')
    await git(w.dir, 'commit', '-qm', 'base')
    await git(w.root, 'clone', '-q', '--bare', w.dir, origin)
    await git(w.dir, 'remote', 'add', 'origin', origin)
    await git(w.dir, 'fetch', '-q', 'origin')
    await git(w.root, 'clone', '-q', origin, other)
    for (const m of ['feat(cli): token prompts show a dot per character (#408)', 'feat(cli/slack): kage slack upgrade edits the manifest itself', 'fix(core/slack-scopes): an empty list pastes cleanly', 'refactor(core): one table', 'docs: words'])
      await git(other, 'commit', '-q', '--allow-empty', '-m', m)
    await git(other, 'push', '-q', 'origin', 'main')
    const r = await w.run(['update'], '')
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /✦ Got the new version\./)
    assert.match(r.out, /What's new for you\n(  · .*\n)*  · kage slack upgrade edits the manifest itself\n/)
    assert.match(r.out, /  · Token prompts show a dot per character\n/)
    assert.doesNotMatch(r.out, /Kage slack upgrade/)
    assert.match(r.out, /Fixed\n  · An empty list pastes cleanly\n/)
    assert.doesNotMatch(r.out, /refactor|one table|words|#408|\x1b\[/)
    assert.match(r.out, /I'm not running\. Start me: kage start/)
  })
})

describe('kage update works when the install is a git worktree, whose .git is a file', () => {
  test('it updates instead of saying the install is not a git checkout', async () => {
    const w = world()
    const origin = join(w.root, 'origin.git'), other = join(w.root, 'other')
    await git(w.dir, 'init', '-q', '-b', 'main', '--separate-git-dir', join(w.root, 'repo.git'))
    assert.ok(statSync(join(w.dir, '.git')).isFile())
    await git(w.dir, 'add', '-A')
    await git(w.dir, 'commit', '-qm', 'base')
    await git(w.root, 'clone', '-q', '--bare', w.dir, origin)
    await git(w.dir, 'remote', 'add', 'origin', origin)
    await git(w.dir, 'fetch', '-q', 'origin')
    await git(w.root, 'clone', '-q', origin, other)
    await git(other, 'commit', '-q', '--allow-empty', '-m', 'fix: a newer thing')
    await git(other, 'push', '-q', 'origin', 'main')
    const r = await w.run(['update'], '')
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /✦ Got the new version\./)
  })
})

describe('kage update inside a Kage session goes through the hub and prints the same lines', () => {
  const hub = (w: ReturnType<typeof world>, answer: object) => {
    const asked: object[] = []
    const server = createServer(sock => sock.on('data', b => { asked.push(JSON.parse(String(b))); sock.write(JSON.stringify({ type: 'update', ...answer }) + '\n') }))
    server.listen(join(w.conf, 'router.sock'))
    return { asked, server }
  }
  const ready = (s: ReturnType<typeof hub>['server']) => new Promise(res => s.on('listening', res))
  test('a moved checkout says what is new and that the hub switches later, and sends no ref', async () => {
    const w = world()
    const h = hub(w, { moved: { old: 'aaa', new: 'bbb', packages: true, subjects: ['feat(cli): a new thing (#1)', 'fix(core): a fixed thing', 'docs: words'] } })
    await ready(h.server)
    const r = await w.run(['update'], '', { KAGE_CLAUDE: '1' })
    h.server.close()
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /Got the new version\./)
    assert.match(r.out, /I'll switch over when I'm not in the middle of anything, after I install what it needs\./)
    assert.match(r.out, /What's new for you\n  · A new thing\n/)
    assert.match(r.out, /Fixed\n  · A fixed thing\n/)
    assert.deepEqual(h.asked.map(a => Object.keys(a).sort()), [['ownerKey', 'stable', 'type']])
  })
  test('already current says so, and a refusal from the hub exits 1 with its words', async () => {
    const w = world()
    let h = hub(w, { current: true })
    await ready(h.server)
    const r = await w.run(['update', '--stable'], '', { KAGE_CLAUDE: '1' })
    h.server.close()
    assert.match(r.out, /already on the newest version/)
    assert.equal((h.asked[0] as { stable: boolean }).stable, true)
    w.run(['help'], '')
    h = hub(w, { refused: 'this checkout has local changes, so it was left as it is: a.ts' })
    await ready(h.server)
    const bad = await w.run(['update'], '', { KAGE_CLAUDE: '1' })
    h.server.close()
    assert.equal(bad.code, 1)
    assert.match(bad.out, /This checkout has local changes/)
  })
  test('with no hub it says Kage is not running and exits 3', async () => {
    const r = await world().run(['update'], '', { KAGE_CLAUDE: '1' })
    assert.equal(r.code, 3, r.out)
    assert.match(r.out, /I'm not running\. Start me with kage start\./)
  })
})

test('setup run again keeps the saved name when the person presses Enter', async () => {
  const w = world()
  writeFileSync(join(w.conf, 'config.json'), JSON.stringify({ version: 1, name: 'jarvis' }))
  const r = await w.run(['setup'], '\n\nxapp-TEST xoxp-TEST xoxb-TEST\n')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /\[jarvis\]/)
  assert.equal(JSON.parse(readFileSync(join(w.conf, 'config.json'), 'utf8')).name, 'jarvis')
})

test('with no network, saving the Slack tokens says so and does not blame a token', async () => {
  const w = world()
  exe(join(w.root, 'bin', 'curl'), '#!/bin/sh\ncat >/dev/null\nexit 6\n')
  const r = await w.run(['slack', 'save', 'kagetest'], 'xapp-TEST xoxp-TEST xoxb-TEST\n')
  assert.notEqual(r.code, 0)
  assert.match(r.out, /Could not reach Slack/)
  assert.doesNotMatch(r.out, /rejected|SyntaxError/)
})

test('a config file with a mistake is named by config get and by doctor, not read as empty', async () => {
  const w = world()
  writeFileSync(join(w.conf, 'config.json'), '{ "version": 1, "harness": { "maxSessions": 6, } }')
  const r = await w.run(['config', 'get', 'harness.maxSessions'], '')
  assert.notEqual(r.code, 0)
  assert.match(r.out, /config\.json.*not valid JSON/)
})

test('after an install that was cut off, a command says what to run, and kage update and kage start put the packages back', async () => {
  const w = world()
  rmSync(join(w.dir, 'node_modules'))
  mkdirSync(join(w.dir, 'node_modules'))
  exe(join(w.root, 'bin', 'npm'), `#!/bin/sh\nrmdir node_modules && ln -s "${join(REPO, 'node_modules')}" node_modules\n`)
  writeFileSync(join(w.conf, 'config.json'), '{ "version": 1 }')
  const broken = await w.run(['config', 'list'], '')
  assert.notEqual(broken.code, 0)
  assert.match(broken.out, /kage update/)
  assert.doesNotMatch(broken.out, /ERR_MODULE|Cannot find package/)
  writeFileSync(join(w.conf, 'hub.log'), 'a line from the hub\n')
  assert.match((await w.run(['logs', '5'], '')).out, /a line from the hub/)
  assert.equal((await w.run(['help'], '')).code, 0)
  const started = await w.run(['start'], '')
  assert.equal(started.code, 0, started.out)
  assert.ok(existsSync(join(w.dir, 'node_modules', 'zod')))
})

test('kage stop never says it stopped a Kage that a terminal still runs', async t => {
  const w = world(), sock = join(w.conf, 'router.sock')
  const idle = await w.run(['stop'], '')
  assert.deepEqual([idle.code, /not running/.test(idle.out)], [0, true], idle.out)
  const hub = createServer().listen(sock)
  t.after(() => hub.close())
  const r = await w.run(['stop'], '')
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /still running/)
})
