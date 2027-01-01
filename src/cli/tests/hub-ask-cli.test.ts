import { test } from 'node:test'
import { OWN_TERMINAL } from './own-terminal.ts'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLedgers } from '../../runtime/ledger.ts'
import { openStore } from '../../runtime/store.ts'

type Ran = { code: number | 'killed'; out: string; err: string }
type Reply = object | 'silent' | 'hangup'
type After = { after: (f: () => void) => void }

const CALL = '{"version":1,"connectors":{"call":{"command":"echo code $KAGE_CALL_CODE"}}}'

function folder(config = CALL) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-ask-'))
  writeFileSync(join(dir, 'config.json'), config)
  openStore(join(dir, 'kage.db')).saveSessions({ 'C1:5.5': 'id1', 'mail:abc': 'id2' })
  openLedgers(dir).close()
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, KAGE_READ_TOKEN: ____, ...base } = { ...process.env, ...OWN_TERMINAL }
  const env: NodeJS.ProcessEnv = { ...base, HOME: dir, KAGE_ENV: join(dir, 'env'), NO_COLOR: '1', NODE_OPTIONS: '--disable-warning=ExperimentalWarning' }
  const run = (line: string, extra: NodeJS.ProcessEnv = {}, timeout = 30_000) => new Promise<Ran>(res => {
    const [cli, ...args] = line.split(' ')
    execFile(process.execPath, [new URL(`../${cli}.ts`, import.meta.url).pathname, ...args], { env: { ...env, ...extra }, encoding: 'utf8', timeout },
      (e, out, err) => res({ code: e ? e.killed ? 'killed' : Number(e.code) : 0, out, err }))
  })
  return { dir, run }
}

async function hub(t: After, reply: Reply) {
  const world = folder(), asked: string[] = [], open: Socket[] = []
  const server = createServer(s => { open.push(s); s.on('data', b => {
    asked.push((JSON.parse(String(b).split('\n')[0]!) as { type: string }).type)
    if (reply === 'hangup') s.end()
    else if (reply !== 'silent') s.end(JSON.stringify(reply) + '\n')
  }) }).listen(join(world.dir, 'router.sock'))
  t.after(() => { open.forEach(s => s.destroy()); server.close() })
  await new Promise(r => server.once('listening', r))
  return { ...world, asked }
}

const INSIDE = { KAGE_CLAUDE: '1' }
const ran = (code: number, out: string, err: string): Ran => ({ code, out: out && `${out}\n`, err: err && `${err}\n` })
const fail = (err: string, code = 1) => ran(code, '', err)
const ok = (out: string, err = '') => ran(0, out, err)
const NOT_RUNNING = fail("✦ I'm not running. Start me with kage start.", 3)
const inside = (why: string) => fail(`This shell runs inside Kage: ${why}`)
const older = (what: string) => fail(`The hub runs older code: kage restart picks up ${what}.`)
const unanswering = (what: string) => fail(`✦ I'm not answering. If I run older code, kage restart picks up ${what}.`)
const terminal = fail('Kage refused this: no. In your own terminal, that means owner.key is missing or changed since the hub started: run kage restart --cut-running.')

const GUARDED: [string, Ran][] = [
  ['away on', inside('a session uses its own away and back tools. The owner runs kage away in their own terminal.')],
  ['post dm hi', inside('a session posts with its own tools. The owner runs kage post in their own terminal.')],
  ['schedule rm j1', inside('a session changes jobs with its own schedule tools. The owner runs kage schedule in their own terminal.')],
  ['schedule nonsense', inside('a session changes jobs with its own schedule tools. The owner runs kage schedule in their own terminal.')],
  ['stop C1:5.5', inside('a session cannot stop a thread. The owner runs kage stop in their own terminal, or writes "@kage stop" in the thread.')],
  ['tell C1:5.5 hi', inside('a session cannot speak as the owner.')],
  ['tell', inside('a session cannot speak as the owner.')],
  ['kagelet-act run watcher', inside('a session runs a kagelet with its kagelet tool, not this command.')],
  ['trust revoke T1', inside('a session cannot change the trust record.')],
  ['relay allow C1:5.5', inside('a session cannot change the relay list.')],
  ['relay nonsense', inside('a session cannot change the relay list.')],
]

test('a guarded verb refuses inside a Kage session before it looks for the hub', async t => {
  const live = await hub(t, { ok: true, text: 'done' }), dead = folder()
  await Promise.all(GUARDED.map(async ([line, want]) => {
    assert.deepEqual(await live.run(line, INSIDE), want, line)
    assert.deepEqual(await dead.run(line, INSIDE), want, line)
  }))
  assert.deepEqual(live.asked, [])
})

const FIRST_LINE: [string, number, string][] = [
  ['away', 2, 'Usage: kage away on [--until HH:MM] [a note], or kage away off'],
  ['away on --until', 2, 'Usage: kage away on [--until HH:MM] [a note], or kage away off'],
  ['away off now', 2, 'Usage: kage away on [--until HH:MM] [a note], or kage away off'],
  ['post dm', 2, 'Usage: kage post <dm, or a thread: its place, key or Slack link in quotes> <text>'],
  ['schedule rm --nope', 2, "Unknown option '--nope'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- \"--nope\""],
  ['tell --timeout soon C1:5.5 hi', 2, 'Usage: kage thread send [--wait] [--timeout 30m] [--json] [--jq <filter>] <place> <message, or - to read it from stdin>'],
  ['kagelet-act run', 2, 'Usage: kage kagelet run <kagelet> [--json]'],
]

test('bad arguments answer with usage, inside a session too', async () => {
  const w = folder()
  await Promise.all(FIRST_LINE.map(async ([line, code, first]) => {
    const r = await w.run(line, INSIDE)
    assert.equal(r.code, code, line)
    assert.equal(r.out, '', line)
    assert.equal(r.err.split('\n')[0], first, line)
  }))
})

test('bad arguments that are only read once the hub is there', async t => {
  const w = await hub(t, { ok: true }), dead = folder()
  assert.match((await w.run('schedule nonsense')).err, /^Usage:\n {2}kage schedule add/)
  assert.equal((await dead.run('schedule nonsense')).code, 2)
  assert.equal((await dead.run('schedule rm')).code, 2)
  assert.deepEqual(await w.run('tell'), fail('Usage: kage thread send [--wait] [--timeout 30m] [--json] [--jq <filter>] <place> <message, or - to read it from stdin>', 2))
  assert.deepEqual(await dead.run('tell'), NOT_RUNNING)
  assert.deepEqual(await w.run('relay nonsense'), fail('Usage: kage relay allow <place or key> | allow channel <#name or channel id> | deny <same> | list', 2))
  assert.deepEqual(await dead.run('relay nonsense'), NOT_RUNNING)
  assert.deepEqual(await w.run('trust add U1 step'), fail('Usage: kage trust list | asks | add <teammate id> <kind> <reach> | revoke <id>'))
  assert.deepEqual(w.asked, [])
})

const VERBS = ['away on', 'post dm hi', 'schedule rm j1', 'stop C1:5.5', 'tell C1:5.5 hi', 'thread-meta pin C1:5.5', 'kagelet-act run watcher', 'trust revoke T1', 'trust add U1 step x', 'relay list', 'update', 'call']

test('with no hub socket every verb but update says Kage is not running', async () => {
  const w = folder()
  await Promise.all(VERBS.map(async line => assert.deepEqual(await w.run(line), NOT_RUNNING, line)))
})

test('a socket nothing answers on', async () => {
  const w = folder()
  writeFileSync(join(w.dir, 'router.sock'), '')
  await Promise.all(VERBS.map(async line => assert.deepEqual(await w.run(line), NOT_RUNNING, line)))
})

const GONE: Record<string, [hangup: Ran, silent: Ran]> = {
  'away on': [NOT_RUNNING, fail('Not changed: Kage did not answer.')],
  'post dm hi': [NOT_RUNNING, fail('Not posted: Kage did not answer.')],
  'schedule rm j1': [NOT_RUNNING, fail('Not done: Kage did not answer.')],
  'stop C1:5.5': [NOT_RUNNING, unanswering('kage thread stop <thread>')],
  'tell C1:5.5 hi': [NOT_RUNNING, fail('Could not tell C1:5.5: silent.')],
  'thread-meta pin C1:5.5': [NOT_RUNNING, unanswering('kage thread pin')],
  'kagelet-act run watcher': [NOT_RUNNING, unanswering('kage kagelet run')],
  'trust revoke T1': [fail('Kage did not answer: down'), fail('Kage did not answer: silent')],
  'call': [NOT_RUNNING, fail('No call: Kage did not answer.')],
}

test('a hub that hangs up', async t => {
  const w = await hub(t, 'hangup')
  await Promise.all(Object.entries(GONE).map(async ([line, [want]]) => assert.deepEqual(await w.run(line), want, line)))
  assert.deepEqual(await w.run('update'), fail('Kage did not answer: down'))
  assert.deepEqual(await w.run('relay list'), NOT_RUNNING)
})

test('a sandbox that blocks the connection is named, and never read as a Kage that is not running', { skip: process.getuid?.() === 0 }, async t => {
  const w = await hub(t, { ok: true })
  chmodSync(join(w.dir, 'router.sock'), 0)
  for (const command of ['tell C1:5.5 hi', 'threads', 'status', 'status --json', 'reload']) {
    const r = await w.run(command)
    assert.equal(r.code, 4, `${command}: ${r.err}`)
    assert.match(r.err, /a sandbox blocks it.*outside the sandbox/)
    assert.doesNotMatch(r.err, /kage start/)
  }
})
test('a hub that stays silent', async t => {
  const w = await hub(t, 'silent')
  await Promise.all([
    ...Object.entries(GONE).map(async ([line, [, want]]) => assert.deepEqual(await w.run(line), want, line)),
    w.run('relay list', {}, 8000).then(r => assert.deepEqual(r, fail('Kage did not answer.'))),
    w.run('relay allow C1:5.5', {}, 8000).then(r => assert.deepEqual(r, fail('Kage did not answer. kage relay list shows whether it was saved.'))),
  ])
})

test('a hub that refuses', async t => {
  const w = await hub(t, { refused: 'no' })
  const want: [string, Ran][] = [
    ['away on', fail('Not changed: no.')],
    ['post dm hi', fail('Not posted: no.')],
    ['schedule rm j1', fail('Not done: no.')],
    ['stop C1:5.5', terminal],
    ['tell C1:5.5 hi', fail('Could not tell C1:5.5: no.')],
    ['thread-meta pin C1:5.5', terminal],
    ['kagelet-act run watcher', terminal],
    ['trust revoke T1', fail('Refused: no.')],
    ['relay list', fail('Refused: no.')],
    ['update', fail('No')],
    ['call', fail('No call: no. Set voiceToken in secrets.json and restart.')],
  ]
  await Promise.all(want.map(async ([line, r]) => assert.deepEqual(await w.run(line), r, line)))
})

test('an answer that carries nothing', async t => {
  const w = await hub(t, {})
  const want: [string, Ran][] = [
    ['away on', fail('Not changed: the hub gave no answer.')],
    ['post dm hi', fail('Not posted: the hub gave no answer.')],
    ['schedule rm j1', fail('Not done: the hub gave no answer.')],
    ['stop C1:5.5', older('kage thread stop <thread>')],
    ['tell C1:5.5 hi', fail('Could not tell C1:5.5: the hub gave no answer.')],
    ['thread-meta pin C1:5.5', older('kage thread pin')],
    ['kagelet-act run watcher', older('kage kagelet run')],
    ['trust revoke T1', fail('Not done: the hub gave no answer.')],
    ['call', fail('No call: the hub gave no code. Set voiceToken in secrets.json and restart.')],
    ['trust add U1 step x', fail('Not done: the hub gave no answer.')],
    ['relay list', fail('Not done: the hub gave no answer.')],
    ['update', fail('Not done: the hub gave no answer.')],
    ['reload', fail('The hub gave no answer. It may run older code: kage restart applies the file.')],
  ]
  await Promise.all(want.map(async ([line, r]) => assert.deepEqual(await w.run(line), r, line)))
})

test('empty text is older code to a thread verb, and an answer to the rest', async t => {
  const w = await hub(t, { text: '' })
  assert.deepEqual(await w.run('stop C1:5.5'), older('kage thread stop <thread>'))
  assert.deepEqual(await w.run('thread-meta pin C1:5.5'), older('kage thread pin'))
  assert.deepEqual(await w.run('kagelet-act run watcher'), { code: 0, out: '\n', err: '' })
  assert.deepEqual(await w.run('away on'), { code: 0, out: '\n', err: '' })
  assert.deepEqual(await w.run('schedule rm j1'), { code: 0, out: '\n', err: '' })
})

test('a hub that does it', async t => {
  const w = await hub(t, { ok: true, text: 'fine', keys: ['C1:5.5'], code: '42', current: true })
  const want: [string, Ran][] = [
    ['away on', ok('fine')],
    ['post dm hi', ok('Posted in the DM with Kage.')],
    ['post C1:5.5 hi', ok('Posted in C1:5.5.')],
    ['schedule rm j1', ok('fine')],
    ['stop C1:5.5', ok('C1:5.5: fine')],
    ['tell C1:5.5 hi', ok('', 'Told C1:5.5.')],
    ['thread-meta pin C1:5.5', ok('C1:5.5: fine')],
    ['kagelet-act run watcher', ok('fine')],
    ['trust revoke T1', ok('', 'fine.')],
    ['relay allow C1:5.5', ok('C1:5.5', 'Allowed C1:5.5.')],
    ['update', ok('current')],
    ['call', ok('code 42')],
  ]
  await Promise.all(want.map(async ([line, r]) => assert.deepEqual(await w.run(line), r, line)))
})
