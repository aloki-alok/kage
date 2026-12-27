import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ARGS, appRunner } from '../app-run.ts'
import { KEY, call, setup } from './app-bridge-setup.ts'

function script(body: string) {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-run-')), 'kage')
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}

test('a run gives a report built from its command, without color codes, and says whether it worked', async () => {
  const run = appRunner({ command: script(`printf '\\033[32m%s\\033[0m\\n\\n' "$*"; [ "$1" != update ]`), env: process.env })
  assert.deepEqual(await run('tunnel'), { ok: true, summary: 'Tailscale is ready.', fine: ['tunnel on'], problems: [] })
  const failed = await run('update')
  assert.deepEqual([failed.ok, failed.summary], [false, 'update'])
  assert.equal(failed.problems[0]!.details, 'update')
})

test('a command is told the app is asking, so it can answer with lines the app can word', async () => {
  const run = appRunner({ command: script(`[ -n "$KAGE_APP_REPORT" ] && echo 'kage-app-lines [{"kind":"fail","text":"not running: kage start","app":{"say":"Kage is not running."}}]'; exit 1`), env: process.env })
  const got = await run('check')
  assert.equal(got.summary, '1 thing needs attention.')
  assert.equal(got.problems[0]!.say, 'Kage is not running.')
})

test('a second press while one runs does not start another', async () => {
  const run = appRunner({ command: script('sleep 0.3; echo done'), env: process.env })
  const first = run('start'), second = await run('restart')
  assert.deepEqual([second.ok, second.summary], [false, 'Kage is still busy with the last one. Try again in a moment.'])
  assert.equal((await first).ok, true)
  assert.equal((await run('restart')).ok, true)
})

test('a command that hangs is stopped with everything it started, and says so', async () => {
  const mark = join(mkdtempSync(join(tmpdir(), 'kage-run-')), 'still-running')
  const run = appRunner({ command: script(`sh -c 'sleep 0.6; touch ${mark}'\necho after`), env: process.env, mostMs: 200 })
  const got = await run('check')
  assert.equal(got.ok, false)
  assert.match(got.summary, /too long/)
  await new Promise(r => setTimeout(r, 700))
  assert.equal(existsSync(mark), false)
  assert.match((await run('restart')).summary, /still working, so it did not restart/)
  assert.match((await run('stop')).summary, /still working, so it did not stop/)
})

test('only the signed-in app itself may run a command, and only one on the list', async t => {
  const ran: string[] = []
  const { port, signIn } = await setup(t, undefined, undefined, async name => { ran.push(name); return { ok: true, summary: KEY, fine: [], problems: [] } })
  const cookie = await signIn(), origin = `http://127.0.0.1:${port}`
  assert.equal((await call(port, 'POST', '/api/run/start', { origin })).status, 401)
  assert.equal((await call(port, 'POST', '/api/run/start', { cookie, origin: 'https://evil.example.com' })).status, 403)
  assert.equal((await call(port, 'POST', '/api/run/start', { cookie })).status, 403)
  assert.equal((await call(port, 'GET', '/api/run/start', { cookie, origin })).status, 405)
  assert.equal((await call(port, 'POST', '/api/run/uninstall', { cookie, origin })).status, 404)
  assert.deepEqual(ran, [])
  const good = await call(port, 'POST', '/api/run/start', { cookie, origin })
  assert.deepEqual(ran, ['start'])
  assert.equal(good.body.includes(KEY), false)
})

test('Pair Chrome from the app pairs again, even when Chrome was paired before', async () => {
  const run = appRunner({ command: script('echo "$*"'), env: process.env })
  assert.equal((await run('pair-chrome')).ok, true)
  assert.deepEqual(ARGS['pair-chrome'], ['connector', 'on', 'browser', '--reinstall'])
})

test('Sign in to Tailscale opens the Tailscale app, then offers to try the address again', async () => {
  const opened = join(mkdtempSync(join(tmpdir(), 'kage-run-')), 'opened')
  const run = appRunner({ command: script('exit 9'), env: process.env, others: { tailscale: [script(`echo "$*" > ${opened}`), ['-a', 'Tailscale']] } })
  const got = await run('tailscale')
  assert.equal(readFileSync(opened, 'utf8'), '-a Tailscale\n')
  assert.deepEqual([got.ok, got.problems[0]!.fix], [true, { run: 'tunnel' }])
})

test('Sign in to Claude runs the documented sign-in, keeps its input open, and none of what it prints reaches the app', async () => {
  const login = script(`echo "visit https://claude.ai/oauth/authorize?code=abc123"; echo "$*"; [ -p /dev/stdin ] || [ -S /dev/stdin ]`)
  const run = appRunner({ command: script('exit 9'), env: process.env, others: { 'claude-sign-in': [login, ['auth', 'login']] } })
  const got = await run('claude-sign-in')
  assert.deepEqual(got, { ok: true, summary: 'You are signed in to Claude.', fine: [], problems: [] })
})

test('a sign-in that does not finish says so, without what it printed, and never blocks other buttons meanwhile', async () => {
  const run = appRunner({ command: script('echo started'), env: process.env, others: { 'claude-sign-in': [script('echo code=abc123; sleep 0.3; exit 1'), []] } })
  const first = run('claude-sign-in')
  assert.equal((await run('restart')).ok, true)
  const got = await first
  assert.equal(got.ok, false)
  assert.equal(JSON.stringify(got).includes('abc123'), false)
  assert.match(got.summary, /did not finish/)
})

test('the Claude check reads the status the program prints, and tells signed out apart from unreadable', async () => {
  const check = (body: string) => appRunner({ command: script('exit 9'), env: process.env, others: { 'claude-status': [script(body), []] } })('claude-status')
  const yes = await check(`echo '{"loggedIn":true}'`)
  assert.deepEqual([yes.ok, yes.problems], [true, []])
  const no = await check(`echo 'a warning' >&2; echo '{"loggedIn":false}'; exit 1`)
  assert.deepEqual([no.ok, no.problems[0]?.fix], [false, { run: 'claude-sign-in' }])
  const lost = await check('echo boom; exit 1')
  assert.deepEqual([lost.ok, lost.problems.some(p => p.fix && 'run' in p.fix && p.fix.run === 'claude-sign-in')], [false, false])
})

test('a new sign-in replaces the one left open, and cancel stops it', { timeout: 20_000 }, async () => {
  const marks = mkdtempSync(join(tmpdir(), 'kage-signin-'))
  const login = script(`n=$(ls ${marks} | wc -l | tr -d ' '); touch ${marks}/$n; sleep 3`)
  const run = appRunner({ command: script('exit 9'), env: process.env, others: { 'claude-sign-in': [login, []] } })
  const started = async (count: number) => { for (let i = 0; i < 100 && readdirSync(marks).length < count; i++) await new Promise(r => setTimeout(r, 20)) }
  const first = run('claude-sign-in')
  await started(1)
  const second = run('claude-sign-in')
  await started(2)
  assert.equal((await first).ok, false)
  assert.equal((await run('claude-sign-in-cancel')).ok, true)
  assert.equal((await second).ok, false)
})
