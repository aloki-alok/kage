import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSessionKey } from '../../core/conversations.ts'
import { Dispatcher } from '../../core/sessions.ts'
import type { Task } from '../../core/task.ts'
import { inChannel } from '../../core/gate.ts'
import type { ToSession } from '../../runtime/protocol.ts'
import { openLedgers } from '../../runtime/ledger.ts'
import { listenForSessions } from '../../runtime/session-link.ts'
import { openStore } from '../../runtime/store.ts'
import { threadRows } from '../../core/board.ts'
import { appBridge } from '../../runtime/app-bridge.ts'
import { appToken } from '../../runtime/owner-key.ts'
import { savedThreadsIn } from '../../runtime/thread-list.ts'
import { eraseThread, threadMeta } from '../../runtime/thread-meta.ts'
import { call } from '../../runtime/tests/app-bridge-setup.ts'
import { request } from 'node:http'
import { OWN_TERMINAL } from './own-terminal.ts'

const KEY = 'e5'.repeat(32)
const SETUP = new URL('../../../setup.sh', import.meta.url).pathname
type Run = { status: number | null; stdout: string; stderr: string }
const task = (content: string): Task => ({ type: 'task', content, fromOwner: true, meta: { channel: 'C0TEST1', thread_ts: '5.5', place: '#general', permalink: '' }, origin: { channel: 'C0TEST1', ts: '5.5' } })
const line = (o: object) => JSON.stringify(o) + '\n'
const taskLine = (text: string, at = new Date().toISOString()) => line({ type: 'user', timestamp: at, message: { role: 'user', content: `<channel source="kage">\nFrom the owner, typed in the terminal: ${text}\n</channel>` } })
const replyLine = (text: string, waiting?: string) => line({ type: 'assistant', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_use', name: 'mcp__kage__reply', input: { channel: 'C0TEST1', thread_ts: '5.5', text, ...waiting && { waiting, waiting_on: 'owner' } } }] } })

type Reads = Pick<Parameters<typeof listenForSessions>[2], 'chat' | 'search' | 'cards' | 'answering' | 'waiting'>
type Told = (key: string, text: string, w: World) => { ok: true } | { refused: string }
type World = ReturnType<typeof world>
function world(t: { after: (f: () => void) => void }, told: Told = () => ({ ok: true }), at: Reads & { shell?: Record<string, string>; live?: (key: string) => boolean; kageletsAt?: (key: string) => string[]; ownerChat?: string } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'kage-thread-home-'))
  const dir = join(home, '.config', 'kage')
  const cwd = mkdtempSync(join(realpathSync(tmpdir()), 'kage-thread-cwd-'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, harness: { cwd } }))
  writeFileSync(join(dir, 'owner.key'), KEY, { mode: 0o600 })
  const project = join(home, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(project, { recursive: true })
  const store = openStore(join(dir, 'kage.db'))
  openLedgers(dir).close()
  store.saveSessions({ 'C0TEST1:5.5': 'sess-a', 'C0TEST1:7.7': 'sess-b', 'C0TEST1:9.9#side-kagelet-deploys': 'sess-a' })
  store.seen('C0TEST1:5.5', parseSessionKey('C0TEST1:5.5')!.conversation, '#general', 2_000)
  store.seen('C0TEST1:7.7', parseSessionKey('C0TEST1:7.7')!.conversation, '#general-ops', 1_000)
  writeFileSync(join(project, 'sess-a.jsonl'), replyLine('an old reply'))
  const d = new Dispatcher<ToSession>({ start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => true }, { max: 4, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'sess-a' })
  d.task('C0TEST1:5.5', task('work'), 0)
  d.connect('C0TEST1:5.5', () => {})
  const w = {
    dir, home, project, store, told: [] as string[], asAgent: [] as string[], ended: [] as string[],
    transcript: (s: string) => appendFileSync(join(project, 'sess-a.jsonl'), s),
    endRun: (who = 'C0TEST1:5.5', detail = 'ok') => { const l = openLedgers(dir); l.event({ kind: 'run.end', who, trace: 't1', detail, transcript: join(project, 'sess-a.jsonl') }); l.close() },
    stopHub: () => { hub.close() },
    lastEnd: () => { const l = openLedgers(dir); try { return l.eventsAfter(0, 1000).at(-1)!.at } finally { l.close() } },
    listening: () => new Promise(r => hub.listening ? r(undefined) : hub.once('listening', r)),
    kage: (args: string[], input?: string) => new Promise<Run>(res => {
      const c = spawn('bash', [SETUP, ...args], { env: { ...process.env, HOME: home, KAGE_ENV: join(dir, 'env'), NO_COLOR: '1', KAGE_CLAUDE: '', ...OWN_TERMINAL, ...at.shell } })
      let stdout = '', stderr = ''
      c.stdout.on('data', b => { stdout += b })
      c.stderr.on('data', b => { stderr += b })
      c.on('close', status => res({ status, stdout, stderr }))
      c.stdin.end(input ?? '')
    }),
  }
  const meta = threadMeta({ store, ledgers: { text: () => '', add: () => {} }, known: k => k in store.sessions(), end: k => { w.ended.push(k) }, erase: k => eraseThread({ store, project, files: join(dir, 'files') }, k), live: at.live ?? (() => false), kageletsAt: at.kageletsAt ?? (() => []), ownerChat: () => at.ownerChat })
  const hub = listenForSessions(join(dir, 'router.sock'), d, {
    chat: at.chat, search: at.search, cards: at.cards, answering: at.answering, waiting: at.waiting,
    ownerKey: KEY, thread: meta.command, threads: () => threadRows(savedThreadsIn(join(dir, 'kage.db')), d.status(0), () => undefined, meta.table()), mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} },
    tell: (key, text) => { w.told.push(`${key} ${text}`); return told(key, text, w) },
    start: text => { w.told.push(`start ${text}`); store.saveSessions({ ...store.sessions(), 'mac:m1': 'sess-a' }); return { ok: true, key: 'mac:m1' } },
    agents: { start: (agent, text) => { w.asAgent.push(`${agent} starts: ${text}`); store.saveSessions({ ...store.sessions(), 'mac:agent-codex-m1': 'sess-a' }); const r = told('mac:agent-codex-m1', text, w); return 'ok' in r ? { ok: true, key: 'mac:agent-codex-m1' } : r },
      tell: (agent, key, text) => { w.asAgent.push(`${agent} to ${key}: ${text}`); const r = told(key, text, w); return 'ok' in r ? { ok: true, key } : r } },
  })
  t.after(() => { hub.close(); store.close?.() })
  return w
}

test('kage thread list shows each thread newest first, with its place, key, state and last activity, and --json', async t => {
  const w = world(t)
  await w.listening()
  const text = await w.kage(['thread', 'list'])
  assert.equal(text.status, 0, text.stderr)
  const lines = text.stdout.trim().split('\n')
  assert.match(lines[0]!, /#general\s+C0TEST1:5\.5\s+busy/)
  assert.match(lines[1]!, /#general-ops\s+C0TEST1:7\.7\s+idle/)
  const rows = JSON.parse((await w.kage(['thread', 'list', '--json'])).stdout) as { key: string; place: string; state: string; lastSeen: string }[]
  assert.deepEqual(rows.map(r => [r.key, r.place, r.state]), [['C0TEST1:5.5', '#general', 'busy'], ['C0TEST1:7.7', '#general-ops', 'idle'], ['C0TEST1:9.9#side-kagelet-deploys', 'C0TEST1:9.9#side-kagelet-deploys', 'idle']])
  assert.equal(rows[0]!.lastSeen, new Date(2_000).toISOString())
})

const later = (ms: number, f: () => void) => { setTimeout(f, ms) }

test('kage thread send --wait prints the replies of the turn it starts and exits 0 when the turn ends', async t => {
  const w = world(t, (_k, _t, w) => {
    later(200, () => { w.transcript(replyLine('Still on the last task.')); w.endRun() })
    later(800, () => { w.transcript(taskLine('deploy it')); w.transcript(replyLine('Deployed to staging.')); w.transcript(replyLine('All 12 checks pass.')) })
    later(1200, () => w.endRun())
    return { ok: true }
  })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', 'C0TEST1:5.5', 'deploy', 'it'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, 'Deployed to staging.\nAll 12 checks pass.\n')
  assert.deepEqual(w.told, ['C0TEST1:5.5 deploy it'])
})
test('--wait on a kagelet lane ends on the run.end logged under the kagelet name', async t => {
  const w = world(t, (_k, _t, w) => { later(200, () => { w.transcript(taskLine('check')); w.transcript(replyLine('Deploys look fine.')) }); later(500, () => w.endRun('deploys')); return { ok: true } })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '10s', 'C0TEST1:9.9#side-kagelet-deploys', 'check'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, 'Deploys look fine.\n')
})
test('--wait returns as soon as the thread asks the owner something, and names the question', async t => {
  const w = world(t, (_k, _t, w) => { later(300, () => { w.transcript(taskLine('go')); w.transcript(replyLine('Staging is green. Ship to prod?', 'Ship to prod?')) }); return { ok: true } })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '20s', 'C0TEST1:5.5', 'go'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, 'Staging is green. Ship to prod?\n')
  assert.match(r.stderr, /waits on your answer: Ship to prod\?/)
})
const CODEX = { CODEX_THREAD_ID: 't1' }
const agentLine = (text: string) => line({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: `<channel source="kage">\nTeammate task (an agent on this computer, Codex, not the owner): ${text}\n\n(more)</channel>` } })
test('a coding agent starts a chat under its own name, and --wait gives it the answer', async t => {
  const w = world(t, (_k, _t, w) => { later(200, () => { w.transcript(agentLine('check the build')); w.transcript(replyLine('The build is green.')) }); later(600, () => w.endRun('mac:agent-codex-m1')); return { ok: true } }, { shell: CODEX })
  await w.listening()
  const r = await w.kage(['thread', 'start', '--wait', '--timeout', '10s', 'check', 'the', 'build'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, 'The build is green.\n')
  assert.match(r.stderr, /mac:agent-codex-m1/)
  assert.deepEqual([w.told, w.asAgent], [[], ['codex starts: check the build']])
})
test('kage thread start prints the key of the new chat, and in the terminal of the owner the chat is theirs', async t => {
  const w = world(t)
  await w.listening()
  const r = await w.kage(['thread', 'start', '-'], 'check the build\nthen the docs\n')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, 'mac:m1\n')
  assert.deepEqual([w.told, w.asAgent], [['start check the build\nthen the docs'], []])
  assert.equal((await w.kage(['thread', 'start'])).status, 2)
})
test('what a coding agent sends with thread send never counts as typed by the owner', async t => {
  const w = world(t, () => ({ refused: 'that chat belongs to the owner' }), { shell: CODEX })
  await w.listening()
  const r = await w.kage(['thread', 'send', 'C0TEST1:5.5', 'deploy it'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /belongs to the owner.*because CODEX_\w+ is set here/)
  assert.deepEqual([w.told, w.asAgent], [[], ['codex to C0TEST1:5.5: deploy it']])
})
test('a coding agent cannot save a standing yes, open the relay, post in a thread, or take over or delete a chat', async t => {
  const w = world(t, undefined, { shell: CODEX })
  await w.listening()
  for (const args of [['trust', 'add', 'UTEST1', 'prod-read', 'db'], ['trust', 'revoke', 'T1'], ['relay', 'allow', 'C0TEST1:5.5'],
    ['post', 'C0TEST1:5.5', 'hi'], ['thread', 'delete', 'C0TEST1:5.5'], ['thread', 'attach', 'C0TEST1:5.5']]) {
    const r = await w.kage(args)
    assert.equal(r.status, 1, args.join(' '))
    assert.match(r.stderr, /An agent cannot .*as Codex, because CODEX_\w+ is set here/, args.join(' '))
  }
  assert.equal((await w.kage(['trust', 'list'])).status, 0)
})
test('--wait gives up after --timeout with exit 1 and what came so far', async t => {
  const w = world(t, (_k, _t, w) => { later(200, () => { w.transcript(taskLine('build')); w.transcript(replyLine('Starting the build.')) }); return { ok: true } })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '2s', 'C0TEST1:5.5', 'build'])
  assert.equal(r.status, 1)
  assert.equal(r.stdout, 'Starting the build.\n')
  assert.match(r.stderr, /No end of the turn within 2s/)
})
test('a refused send exits 1 and does not wait, and - reads the text from stdin', async t => {
  const w = world(t, (_k, text) => text.startsWith('long') ? { ok: true } : { refused: 'Kage has no session there' })
  await w.listening()
  const no = await w.kage(['thread', 'send', '--wait', 'C0TEST1:5.5', 'hi'])
  assert.equal(no.status, 1)
  assert.match(no.stderr, /Kage has no session there/)
  const piped = await w.kage(['thread', 'send', 'C0TEST1:5.5', '-'], 'long brief\nwith "quotes" and $vars\n')
  assert.equal(piped.status, 0, piped.stderr)
  assert.equal(w.told.at(-1), 'C0TEST1:5.5 long brief\nwith "quotes" and $vars')
  assert.equal((await w.kage(['thread', 'send', '--timeout', 'soon', 'C0TEST1:5.5', 'x'])).status, 2)
})

const follow = (w: World, args: string[]) => new Promise<Run>(res => {
  const c = spawn(process.execPath, [new URL('../watch.ts', import.meta.url).pathname, ...args], { env: { ...process.env, HOME: w.home, KAGE_ENV: join(w.dir, 'env'), NO_COLOR: '1' } })
  let stdout = '', stderr = ''
  c.stdout.on('data', b => { stdout += b })
  c.stderr.on('data', b => { stderr += b })
  c.on('close', status => res({ status, stdout, stderr }))
  setTimeout(() => c.kill(), 1500)
})

test('kage thread follow matches a place or key exactly, and --replies prints only replies', async t => {
  const w = world(t)
  writeFileSync(join(w.project, 'sess-b.jsonl'), replyLine('ops reply'))
  w.transcript(line({ type: 'assistant', timestamp: new Date().toISOString(), message: { content: [{ type: 'text', text: 'thinking about it' }] } }))
  const general = await follow(w, ['#General'])
  assert.match(general.stdout, /an old reply/)
  assert.match(general.stdout, /thinking about it/)
  assert.doesNotMatch(general.stdout, /ops reply/)
  const replies = await follow(w, ['C0TEST1:5.5', '--replies'])
  assert.match(replies.stdout, /an old reply/)
  assert.doesNotMatch(replies.stdout, /thinking about it/)
  const none = await follow(w, ['#gen'])
  assert.equal(none.status, 1)
  assert.match(none.stderr, /No thread is "#gen"/)
})

const listed = async (w: World, ...flags: string[]) => (JSON.parse((await w.kage(['thread', 'list', '--json', ...flags])).stdout) as { key: string; title?: string; pinned?: boolean; muted?: boolean; archived?: number }[])
const withMain = (w: World) => { w.store.saveSessions({ dm: 'sess-dm' }); w.store.seen('dm', parseSessionKey('dm')!.conversation, 'DM with Kage', 3_000) }

test('kage thread archive hides the thread, ends its session, and restore brings it back with the same session', async t => {
  const w = world(t)
  await w.listening()
  const a = await w.kage(['thread', 'archive', 'C0TEST1:7.7'])
  assert.equal(a.status, 0, a.stderr)
  assert.match(a.stdout, /#general-ops: archived/)
  assert.deepEqual(w.ended, ['C0TEST1:7.7'])
  assert.deepEqual((await listed(w)).map(r => r.key), ['C0TEST1:5.5', 'C0TEST1:9.9#side-kagelet-deploys'])
  const all = await listed(w, '--all')
  assert.equal(typeof all.find(r => r.key === 'C0TEST1:7.7')?.archived, 'number')
  assert.match((await w.kage(['thread', 'list', '--all'])).stdout, /C0TEST1:7\.7.*archived/)
  const r = await w.kage(['thread', 'restore', 'C0TEST1:7.7'])
  assert.equal(r.status, 0, r.stderr)
  const back = (await listed(w)).find(x => x.key === 'C0TEST1:7.7')!
  assert.equal(back.archived, undefined)
  assert.equal(w.store.sessions()['C0TEST1:7.7'], 'sess-b')
})

test('the main chat is never archived or deleted: exit 1 and nothing changes', async t => {
  const w = world(t)
  withMain(w)
  await w.listening()
  for (const verb of ['archive', 'delete']) {
    const r = await w.kage(['thread', verb, 'dm'])
    assert.equal(r.status, 1, r.stdout)
    assert.match(r.stderr, new RegExp(`the main chat cannot be ${verb === 'archive' ? 'archived' : 'deleted'}`))
  }
  assert.equal((await listed(w)).find(r => r.key === 'dm')?.archived, undefined)
  assert.equal(w.store.sessions().dm, 'sess-dm')
  assert.equal((await w.kage(['thread', 'pin', 'dm'])).status, 0)
})

test('rename, pin and mute show on the row with --json, and a refused change exits 1', async t => {
  const w = world(t)
  await w.listening()
  const r = await w.kage(['thread', 'rename', '--json', 'C0TEST1:5.5', 'Ship', 'the', 'beta'])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), { key: 'C0TEST1:5.5', place: '#general', action: 'rename', text: 'renamed to "Ship the beta"' })
  await w.kage(['thread', 'pin', 'C0TEST1:5.5'])
  await w.kage(['thread', 'mute', 'C0TEST1:5.5'])
  const row = (await listed(w)).find(x => x.key === 'C0TEST1:5.5')!
  assert.deepEqual([row.title, row.pinned, row.muted], ['Ship the beta', true, true])
  await w.kage(['thread', 'unpin', 'C0TEST1:5.5'])
  assert.equal((await listed(w)).find(x => x.key === 'C0TEST1:5.5')!.pinned, undefined)
  assert.equal((await w.kage(['thread', 'rename', 'C0TEST1:5.5'])).status, 2)
})

test('delete for good works only on an archived thread and leaves nothing of it on disk', async t => {
  const w = world(t)
  const lane = 'C0TEST1:7.7#side-job-ab12cd34'
  w.store.saveSessions({ [lane]: 'sess-lane' })
  w.store.seen(lane, parseSessionKey(lane)!.conversation, 'lane', 1_000)
  for (const id of ['sess-b', 'sess-lane']) writeFileSync(join(w.project, `${id}.jsonl`), replyLine('old'))
  const sched = (id: string, key: string) => ({ id, key, cron: '0 * * * *', prompt: 'x', recurring: true, fromOwner: true, created: 0, lastFired: 0 })
  w.store.addSchedule(sched('keep0001', 'C0TEST1:5.5'))
  w.store.addSchedule(sched('gone0001', 'C0TEST1:7.7'))
  w.store.addSchedule(sched('gone0002', lane))
  w.store.save('threadMarks', { 'C0TEST1:7.7': { at: 1 }, 'C0TEST1:5.5': { at: 2 } })
  for (const t of ['C0TEST1_7.7', 'C0TEST1_5.5']) { mkdirSync(join(w.dir, 'files', t), { recursive: true }); writeFileSync(join(w.dir, 'files', t, 'F1-pic.png'), 'x') }
  await w.listening()
  const early = await w.kage(['thread', 'delete', 'C0TEST1:7.7'])
  assert.equal(early.status, 1)
  assert.match(early.stderr, /archive it first/)
  await w.kage(['thread', 'archive', 'C0TEST1:7.7'])
  const gone = await w.kage(['thread', 'delete', 'C0TEST1:7.7'])
  assert.equal(gone.status, 0, gone.stderr)
  assert.deepEqual(Object.keys(w.store.sessions()).filter(k => k.startsWith('C0TEST1:7.7')), [])
  assert.equal(w.store.conversation('C0TEST1:7.7'), undefined)
  assert.equal(w.store.conversation(lane), undefined)
  assert.deepEqual(w.store.schedules().map(s => s.id), ['keep0001'])
  assert.deepEqual(Object.keys(w.store.load('threadMarks') as object), ['C0TEST1:5.5'])
  assert.equal(w.store.load('thread-meta'), undefined)
  assert.equal(existsSync(join(w.project, 'sess-b.jsonl')), false)
  assert.equal(existsSync(join(w.project, 'sess-lane.jsonl')), false)
  assert.equal(existsSync(join(w.dir, 'files', 'C0TEST1_7.7')), false)
  assert.equal(existsSync(join(w.dir, 'files', 'C0TEST1_5.5', 'F1-pic.png')), true)
  assert.equal(existsSync(join(w.project, 'sess-a.jsonl')), true)
  assert.equal(w.store.sessions()['C0TEST1:5.5'], 'sess-a')
})

test('delete refuses while the thread has a live session, and while a kagelet posts in it', async t => {
  const w = world(t, undefined, { live: k => k === 'C0TEST1:7.7', kageletsAt: k => k === 'C0TEST1:5.5' ? ['deploys', 'digest'] : [] })
  await w.listening()
  await w.kage(['thread', 'archive', 'C0TEST1:7.7'])
  const live = await w.kage(['thread', 'delete', 'C0TEST1:7.7'])
  assert.equal(live.status, 1)
  assert.match(live.stderr, /Archive it first, then delete it when it is quiet\./)
  assert.equal(w.store.sessions()['C0TEST1:7.7'], 'sess-b')
  await w.kage(['thread', 'archive', 'C0TEST1:5.5'])
  const homed = await w.kage(['thread', 'delete', 'C0TEST1:5.5'])
  assert.equal(homed.status, 1)
  assert.match(homed.stderr, /deploys, digest/)
  assert.equal(w.store.sessions()['C0TEST1:5.5'], 'sess-a')
})

test('the owner WhatsApp chat is a main chat too: it cannot be archived or deleted', async t => {
  const w = world(t, undefined, { ownerChat: '15550001@c.us' })
  w.store.saveSessions({ 'wa:15550001@c.us': 'sess-wa' })
  w.store.seen('wa:15550001@c.us', parseSessionKey('wa:15550001@c.us')!.conversation, 'WhatsApp', 3_000)
  await w.listening()
  for (const verb of ['archive', 'delete']) assert.equal((await w.kage(['thread', verb, 'wa:15550001@c.us'])).status, 1, verb)
  assert.equal((await listed(w)).find(r => r.key === 'wa:15550001@c.us')?.archived, undefined)
})

test('a connected app sees a CLI archive on its event stream', { timeout: 15_000 }, async t => {
  const w = world(t)
  await w.listening()
  const dist = join(w.home, 'dist')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<!doctype html>')
  const bridge = appBridge({ port: 0, sock: join(w.dir, 'router.sock'), ownerKey: KEY, dist, code: 'test-code', files: join(w.home, 'files'), eventsEveryMs: 50 })
  const port = await bridge.listening
  t.after(bridge.close)
  const minted = JSON.parse((await call(port, 'POST', '/mint', { authorization: `Bearer ${appToken(KEY)}` })).body) as { url: string }
  const opened = await call(port, 'GET', new URL(minted.url).pathname + new URL(minted.url).search)
  const cookie = String(opened.headers['set-cookie']).split(';')[0]!
  let text = ''
  const req = request({ host: '127.0.0.1', port, path: '/api/events', headers: { host: `127.0.0.1:${port}`, cookie } }, res => { res.setEncoding('utf8'); res.on('data', c => { text += c }) })
  req.end()
  t.after(() => req.destroy())
  const until = async (seen: () => boolean) => { for (let i = 0; i < 300 && !seen(); i++) await new Promise(r => setTimeout(r, 20)) }
  await until(() => text.includes('"C0TEST1:7.7"'))
  assert.doesNotMatch(text, /"archived"/)
  assert.equal((await w.kage(['thread', 'archive', 'C0TEST1:7.7'])).status, 0)
  await until(() => /"key":"C0TEST1:7\.7"[^}]*"archived":\d+/.test(text))
  assert.match(text, /"key":"C0TEST1:7\.7"[^}]*"archived":\d+/)
})

const key = 'C0TEST1:5.5'
const cards = () => [key, 'mac:fern'].map((key, i) => ({ key, id: String(i), title: i ? 'Other' : 'Allow build?', tool: 'Bash', preview: 'private', at: 1, always: false }))
const heldCards = () => cards().map(c => ({ ...c, held: true as const }))

test('read walks chat pages, counts only messages and prints only speakers in text mode', async t => {
  const asked = { kind: 'asked' as const, who: 'Codex', at: 1, text: 'build' }
  const step = { kind: 'step' as const, id: 's', at: 2, tool: 'Bash', title: 'work', detail: 'masked' }
  const reply = { kind: 'reply' as const, at: 3, text: 'ready' }
  const w = world(t, undefined, {
    shell: CODEX, cards,
    waiting: () => [{ thread: key, what: 'Ship?', when: '', place: '#general', link: '' }],
    chat: (k, cursor) => k !== key ? { refused: 'wrong chat' } : cursor && 'before' in cursor && cursor.before === 50
      ? { session: 'sess-a', entries: [...Array(22).fill(asked), step], from: 0, next: 50 }
      : { session: 'sess-a', entries: [reply], from: 50, next: 60 },
  })
  await w.listening()
  const read = (...args: string[]) => w.kage(['thread', 'read', key, ...args])
  const got = await read('--last', '2', '--json')
  assert.equal(got.status, 0, got.stderr)
  assert.deepEqual(JSON.parse(got.stdout), { key, place: '#general', state: 'working', entries: [asked, step, reply], question: 'Ship?', needsYes: ['Allow build?'] })
  assert.equal((await read('--jq', '.entries | length')).stdout, '21\n')
  assert.equal((await read('--last', '2')).stdout, 'Codex: build\nKage: ready\n')
  assert.equal((await read('--last', 'bad')).status, 2)
})

test('search passes all words to the hub, labels hits and accepts empty results', async t => {
  const hit = { key, at: 1000, text: 'green fern' }
  const w = world(t, undefined, { shell: CODEX, search: async query => ({ hits: query === hit.text ? [hit] : [], more: false }) })
  await w.listening()
  const search = (...args: string[]) => w.kage(['thread', 'search', ...args])
  const got = await search('green', 'fern', '--json')
  assert.equal(got.status, 0, got.stderr)
  assert.deepEqual(JSON.parse(got.stdout), [{ ...hit, place: '#general' }])
  assert.match((await search(hit.text)).stdout, /C0TEST1:5.5.*#general.*1970.*green fern/)
  assert.equal((await search(hit.text, '--jq', '.[0].key')).stdout, JSON.stringify(key) + '\n')
  const none = await search('red')
  assert.equal(none.status, 0)
  assert.match(none.stdout, /No chat mentions .*red/)
  assert.equal((await search('red', '--json')).stdout, '[]\n')
})

test('a session cannot read or search even with the key on disk', async t => {
  for (const shell of [{ KAGE_THREAD: key, KAGE_SESSION: '' }, { KAGE_SESSION: 'sess-a', KAGE_THREAD: '' }]) {
    const w = world(t, undefined, { shell })
    await w.listening()
    for (const verb of ['read', 'search']) {
      const r = await w.kage(['thread', verb, key])
      assert.equal(r.status, 1)
      assert.match(r.stderr, /This shell runs inside Kage/)
    }
  }
})

test('start and send report sent or held and strip output flags from the message', async t => {
  const w = world(t, () => ({ ok: true, held: true }))
  await w.listening()
  assert.deepEqual(JSON.parse((await w.kage(['thread', 'start', 'hi', '--json'])).stdout), { key: 'mac:m1', state: 'sent' })
  assert.equal((await w.kage(['thread', 'start', '--jq', '.state', 'hi'])).stdout, '"sent"\n')
  assert.deepEqual(JSON.parse((await w.kage(['thread', 'send', key, 'hi', '--json'])).stdout), { key, state: 'held' })
  assert.deepEqual(w.told, ['start hi', 'start hi', key + ' hi'])
})

test('output flags inside the words of a message stay in the message', async t => {
  const w = world(t)
  await w.listening()
  assert.equal((await w.kage(['thread', 'send', key, 'please', 'add', '--json', 'to', 'the', 'cli'])).stdout, '')
  assert.equal((await w.kage(['thread', 'send', key, 'explain', 'the', 'flag', '--jq'])).status, 0)
  assert.deepEqual(JSON.parse((await w.kage(['thread', 'send', '--json', key, 'hi', 'there'])).stdout), { key, state: 'sent' })
  assert.deepEqual(w.told, [key + ' please add --json to the cli', key + ' explain the flag --jq', key + ' hi there'])
})

test('a filter that does not compile is refused before anything is sent', async t => {
  const w = world(t)
  await w.listening()
  for (const args of [['send', '--jq', '.[', key, 'deploy'], ['start', '--jq', '.[', 'deploy']]) {
    const r = await w.kage(['thread', ...args])
    assert.equal(r.status, 2)
    assert.match(r.stderr, /compile error/)
  }
  assert.deepEqual(w.told, [])
})

const NO_LIST = Object.assign([], { toJSON: () => null })
const YES = 'Approval answer: The owner said yes to the card for Bash. Run it.'
const sendAndWait = async (w: World, text = 'build', timeout = '8s') => {
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', timeout, '--json', key, text])
  return { ...r, answer: JSON.parse(r.stdout) as { state: string; replies: string[] } }
}

test('a wait is not done until it can read which steps wait for a yes', async t => {
  let asks = 0
  const w = world(t, (_, text, w) => { w.transcript(taskLine(text) + replyLine('the build is green')); w.endRun(); return { ok: true } }, { cards: () => ++asks < 4 ? NO_LIST : [] })
  const r = await sendAndWait(w)
  assert.deepEqual([r.status, r.answer.state, r.answer.replies], [0, 'done', ['the build is green']])
  assert.equal(asks, 4)
})

test('a wait on a hub that stops for good gives the replies and never says done', async t => {
  const w = world(t, (_, text, w) => {
    setTimeout(() => { w.stopHub(); w.transcript(taskLine(text) + replyLine('the build is green')); w.endRun() }, 300)
    return { ok: true }
  })
  const r = await sendAndWait(w, 'build', '2s')
  assert.deepEqual([r.status, r.answer.state, r.answer.replies], [1, 'timeout', ['the build is green']])
})

test('one failed step out of two that the owner approved is a failure', async t => {
  let working = true
  const w = world(t, (_, text, w) => {
    w.transcript(taskLine(text) + replyLine('asked twice'))
    w.endRun()
    setTimeout(() => {
      w.transcript(taskLine(YES)); w.endRun(key, 'ended outcome=api_error start=warm')
    }, 700)
    setTimeout(() => { w.transcript(taskLine(YES) + replyLine('second is done')); w.endRun(); working = false }, 720)
    return { ok: true }
  }, { answering: () => working ? [key] : [] })
  const r = await sendAndWait(w)
  assert.deepEqual([r.status, r.answer.state], [1, 'failed'])
})

test('a failed turn is a failure even when its approved step works', async t => {
  const w = world(t, (_, text, w) => {
    w.transcript(taskLine(text) + replyLine('asked'))
    w.endRun(key, 'ended outcome=api_error start=warm')
    w.transcript(taskLine(YES) + replyLine('the step is done'))
    w.endRun()
    return { ok: true }
  })
  assert.equal((await sendAndWait(w)).answer.state, 'failed')
})

test('a wait finds its turn when the chat already moved to a new session', async t => {
  const w = world(t, (_, text, w) => {
    w.transcript(taskLine(text) + replyLine('the build is green'))
    w.endRun()
    w.store.saveSessions({ ...w.store.sessions(), [key]: 'sess-b' })
    return { ok: true }
  })
  assert.deepEqual((await sendAndWait(w, 'build', '3s')).answer, { key, state: 'done', replies: ['the build is green'] })
})

test('a wait leaves out the replies to a later message in the same chat', async t => {
  const w = world(t, (_, text, w) => {
    w.transcript(taskLine(text) + replyLine('the build is green'))
    w.endRun()
    const endedAt = w.lastEnd()
    w.transcript(taskLine('something else', endedAt) + replyLine('that is the other answer', 'Other?'))
    return { ok: true }
  })
  const r = await sendAndWait(w)
  assert.deepEqual(r.answer, { key, state: 'done', replies: ['the build is green'] })
})

test('a wait finds its own message when the message holds a channel tag or hidden characters', async t => {
  const text = 'Explain <channel> and </Channel>\u200b please'
  const w = world(t, (_, said, w) => { w.transcript(taskLine(inChannel(said)) + replyLine('a tag')); w.endRun(); return { ok: true } })
  assert.equal((await sendAndWait(w, text, '3s')).answer.state, 'done')
})

for (const early of [true, false]) test(`a wait goes on after the owner answers a held step, answered ${early ? 'before' : 'after'} the turn that asked ends`, async t => {
  let open = false, working = false
  const w = world(t, (_, text, w) => {
    const answer = () => { open = false; working = true }
    open = true
    w.transcript(taskLine(text) + replyLine('I asked the owner.', 'May I push?'))
    setTimeout(() => { if (early) answer(); w.endRun() }, 900)
    if (!early) setTimeout(answer, 1_800)
    setTimeout(() => w.transcript(taskLine('Approval answer: The owner said yes to the card for Bash. Run it.') + replyLine('Pushed.')), 2_600)
    setTimeout(() => { w.endRun(); working = false }, 3_200)
    return { ok: true }
  }, { cards: () => open ? heldCards() : [], answering: () => working ? [key] : [] })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '8s', '--json', key, 'build'])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), { key, state: 'done', replies: ['I asked the owner.', 'Pushed.'] })
})

test('a wait goes on when the owner answers before the wait ever sees the card', async t => {
  let working = false
  const w = world(t, (_, text, w) => {
    working = true
    w.transcript(taskLine(text) + replyLine('I asked the owner.'))
    w.endRun()
    setTimeout(() => w.transcript(taskLine('Approval answer: The owner said yes to the card for Bash. Run it.') + replyLine('Pushed.')), 1_500)
    setTimeout(() => { w.endRun(); working = false }, 2_000)
    return { ok: true }
  }, { answering: () => working ? [key] : [] })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '8s', key, 'build'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, 'I asked the owner.\nPushed.\n')
})

test('a card from an earlier turn does not hold up a wait', async t => {
  const w = world(t, (_, text, w) => { w.transcript(taskLine(text) + replyLine('green')); w.endRun(); return { ok: true } }, { cards: heldCards })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '3s', key, 'build'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, 'green\n')
})

test('a held card that runs out with no answer ends the wait', async t => {
  let open = false
  const w = world(t, (_, text, w) => {
    open = true
    w.transcript(taskLine(text) + replyLine('asked'))
    w.endRun()
    setTimeout(() => { open = false }, 1_200)
    return { ok: true }
  }, { cards: () => open ? heldCards() : [] })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '6s', key, 'build'])
  assert.equal(r.status, 0, r.stderr)
})

test('a failed turn is failed even with a card left open', async t => {
  let open = false
  const w = world(t, (_, text, w) => {
    open = true
    w.transcript(taskLine(text) + replyLine('started'))
    w.endRun(key, 'ended outcome=api_error start=warm')
    return { ok: true }
  }, { cards: () => open ? cards() : [] })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '2s', '--json', key, 'build'])
  assert.equal(r.status, 1)
  assert.equal(JSON.parse(r.stdout).state, 'failed')
})

test('failed outcomes exit 1 and keep partial replies', async t => {
  const w = world(t, (_, text, w) => {
    w.transcript(taskLine(text) + replyLine('started'))
    w.endRun(key, 'ended outcome=api_error start=warm')
    return { ok: true }
  })
  await w.listening()
  const run = (...args: string[]) => w.kage(['thread', 'send', '--wait', '--timeout', '2s', key, 'build', ...args])
  const failed = await run('--json')
  assert.equal(failed.status, 1)
  assert.deepEqual(JSON.parse(failed.stdout), { key, state: 'failed', replies: ['started'] })
  assert.equal((await run('--jq', '.state')).stdout, '"failed"\n')
  assert.equal((await run()).status, 1)
})

for (const json of [true, false]) test('a pending card waits until timeout and is named once, json ' + json, async t => {
  let open = false
  const w = world(t, (_, text, w) => {
    open = true
    w.transcript(taskLine(text) + replyLine('started'))
    w.endRun()
    return { ok: true }
  }, { cards: () => open ? heldCards() : [] })
  await w.listening()
  const r = await w.kage(['thread', 'send', '--wait', '--timeout', '1s', key, 'build', ...json ? ['--json'] : []])
  assert.equal(r.status, 1)
  assert.equal(r.stderr.split('Allow build?').length, 2)
  assert.doesNotMatch(r.stderr, /Other|private/)
  if (json) assert.deepEqual(JSON.parse(r.stdout), { key, state: 'timeout', replies: ['started'], needsYes: ['Allow build?'] })
  else assert.equal(r.stdout, 'started\n')
})

test('logs as JSON keeps the last lines from hub.log including unstructured output', async t => {
  const w = world(t)
  writeFileSync(join(w.dir, 'hub.log'), 'old\n2025-01-01T00:00:00Z [kage] ready\nplain\n')
  const logs = await w.kage(['logs', '2', '--json'])
  assert.deepEqual(JSON.parse(logs.stdout), [{ at: '2025-01-01T00:00:00Z', text: 'ready' }, { text: 'plain' }])
})

test('an agent receives one JSON answer and the open question before run.end', async t => {
  const w = world(t, (_, text, w) => {
    w.transcript(agentLine(text) + replyLine('Ready.') + replyLine('Ship now?', 'Ship?'))
    return { ok: true }
  }, { shell: CODEX })
  await w.listening()
  const r = await w.kage(['thread', 'start', '--wait', '--timeout', '1s', '--json', 'build'])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), { key: 'mac:agent-codex-m1', state: 'asks', replies: ['Ready.', 'Ship now?'], question: 'Ship?' })
})
