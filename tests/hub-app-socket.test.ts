import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createConnection, type Socket } from 'node:net'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { ROW_FIELDS } from './app-row-fields.ts'
import { openStore } from '../src/runtime/store.ts'
import { openLedgers } from '../src/runtime/ledger.ts'
import { deferredApprovals } from '../src/runtime/deferred-approvals.ts'
import { ownerNotes } from '../src/runtime/owner-notes.ts'
import { askSocket } from '../src/runtime/hub-client.ts'
import { kageletsDir, writeJob } from '../src/runtime/kagelets/files.ts'
import { linkToken, readToken } from '../src/runtime/owner-key.ts'
import { freePort } from '../src/runtime/tests/phone-door-setup.ts'
import { emptyInstall, startHub, until } from './local-hub.ts'

const SECRET = 'hidden jev words'
const FAKE_OWNER_KEY = 'ab'.repeat(32)
const PRIVATE = [SECRET, FAKE_OWNER_KEY, linkToken(FAKE_OWNER_KEY, 'mac:seed')]
const PRIVATE_WORDS = PRIVATE.join(' and ')
const SPLIT = 'zq7xv\nthe rest of the key'
const HALVES = SPLIT.split('\n')
const BROKEN_THREAD = 'mac:broken-value'
const SIXTH_WORD_CUTS = `one two three four ${SECRET} more`
const CUT_THREAD = 'mac:cut-topic'
const DISCUSSED = 'CTEST1:1700000000.000001'
const TOLD_THREAD = `mac:slack-${DISCUSSED.replace(':', '-')}`
const leaked = (answer: unknown) => [...PRIVATE, ...HALVES, 'hidden jev'].filter(p => JSON.stringify(answer).includes(p))
const HOME_THREAD = 'mac:kagelet-posts'
const LONG_THREAD = 'mac:long-reply'
const POSTS = `${HOME_THREAD}#side-kagelet-posts`
const OLD = `${HOME_THREAD}#side-kagelet-old`
const OWNER_ONLY = "this needs the owner key, which only the kage command in the owner's own terminal sends"
const OWNER_THREADS = "kage status works in the owner's threads and terminal"

type At = ReturnType<typeof emptyInstall>
type Store = ReturnType<typeof openStore>
type Row = Record<string, unknown> & { id?: string; key?: string; name?: string }
type Answer = Record<string, unknown> & { rows?: Row[]; jobs?: Row[]; kagelets?: Row[]; archivedKagelets?: Row[]; waiting?: Row[]; refused?: string; text?: string }

function seedChats(at: At, store: Store, chats: { key: string; session: string; reply: string; asked?: string }[]) {
  const home = realpathSync(at.home), project = join(home, '.claude', 'projects', home.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(project, { recursive: true })
  for (const { key, session, reply, asked = `find ${PRIVATE_WORDS} please` } of chats) {
    const line = (type: string, content: unknown) => JSON.stringify({ type, uuid: `${type}-${session}`, sessionId: session, timestamp: new Date().toISOString(), message: { role: type, content } })
    const sent = [{ type: 'tool_use', id: `reply-${session}`, name: 'mcp__kage__reply', input: { text: reply } }]
    writeFileSync(join(project, `${session}.jsonl`), `${line('user', asked)}\n${line('assistant', sent)}\n`)
    const [connector, chat] = [key.slice(0, key.indexOf(':')) as 'mac' | 'whatsapp', key.slice(key.indexOf(':') + 1)]
    store.seen(key, { connector, chat, kind: 'dm' }, 'the app', Date.now())
  }
  store.saveSessions(Object.fromEntries(chats.map(c => [c.key, c.session])))
}

const card = (key: string, command: string) => ({
  key, tool: 'Bash', input: { command },
  task: { type: 'task' as const, content: 'x', fromOwner: true, meta: { channel: 'mac', thread_ts: 'seed', place: 'the app', permalink: '' }, origin: { channel: 'mac', ts: '' } },
})

function seed(at: At) {
  writeFileSync(join(at.dir, 'owner.key'), FAKE_OWNER_KEY, { mode: 0o600 })
  writeFileSync(join(at.dir, 'secrets.json'), JSON.stringify({ jevKey: SECRET, voiceAgentKey: SPLIT }), { mode: 0o600 })
  const store = openStore(join(at.dir, 'kage.db'))
  seedChats(at, store, [{ key: 'mac:seed', session: '11111111-1111-4111-8111-111111111111', reply: `${SECRET} ${FAKE_OWNER_KEY}` }, { key: HOME_THREAD, session: '22222222-2222-4222-8222-222222222222', reply: linkToken(FAKE_OWNER_KEY, 'mac:seed') }, { key: LONG_THREAD, session: '44444444-4444-4444-8444-444444444444', reply: `The build is done and here is the key you asked for: ${FAKE_OWNER_KEY} which opens the doors to the store room` }, { key: BROKEN_THREAD, session: '55555555-5555-4555-8555-555555555555', reply: `${SPLIT} is in place` }, { key: CUT_THREAD, session: '66666666-6666-4666-8666-666666666666', reply: SECRET, asked: SIXTH_WORD_CUTS }, { key: TOLD_THREAD, session: '77777777-7777-4777-8777-777777777777', reply: SECRET, asked: SIXTH_WORD_CUTS }])
  store.setTopic(LONG_THREAD, `stored ${FAKE_OWNER_KEY} earlier`)
  store.seen(BROKEN_THREAD, { connector: 'mac', chat: 'broken-value', kind: 'dm' }, `chat about ${FAKE_OWNER_KEY}`, Date.now())
  const long = `say ${'far '.repeat(10)}${FAKE_OWNER_KEY} now`
  for (const [id, prompt] of [['priv1', long], ['priv2', `say ${SPLIT}`]] as const) store.addSchedule({ id, key: 'mac:seed', cron: '0 0 1 1 *', prompt, recurring: true, lane: true, fromOwner: true, created: Date.now(), lastFired: Date.now() })
  store.addSchedule({ id: 'field1', key: BROKEN_THREAD, cron: '0 0 1 1 *', prompt: `check ${PRIVATE_WORDS}`, model: SECRET, trigger: { kind: 'channel', channel: FAKE_OWNER_KEY, match: SECRET, bots: false }, recurring: true, lane: true, fromOwner: true, created: Date.now(), lastFired: Date.now() }, { fails: 0, missing: [SECRET] })
  store.seen(DISCUSSED, { connector: 'slack', chat: 'CTEST1', thread: '1700000000.000001', kind: 'channel' }, '#test', Date.now())
  openLedgers(at.dir).add('reports', ['posts', `saw ${PRIVATE_WORDS}`, `a look at ${PRIVATE_WORDS}`])
  for (const [id, prompt] of [['far1', 'say far'], ['hang1', 'PLEASE-HANG']] as const) store.addSchedule({ id, key: 'mac:seed', cron: '0 0 1 1 *', prompt, recurring: true, lane: true, fromOwner: true, created: Date.now(), lastFired: Date.now() })
  const head = 'thread: kage:app/posts\nschedule: 0 0 1 1 *\ntools: WebSearch\nby: owner'
  writeJob(kageletsDir(at.dir), 'posts', `---\n${head}\nwhy: told ${PRIVATE_WORDS}\nmodel_why: chosen for ${PRIVATE_WORDS}\ntakes: ${PRIVATE_WORDS}\nobjective: keep ${PRIVATE_WORDS} safe\nmeasure: echo 1\ntarget: >= 1\n---\nPost ${SECRET}.\n`)
  writeJob(kageletsDir(at.dir), 'old', `---\n${head}\nwhy: kept ${PRIVATE_WORDS}\narchived: 2026-01-01T00:00:00.000Z\npaused: yes\n---\nOld.\n`)
  writeJob(kageletsDir(at.dir), 'bad', `---\n${head}\nmodel: ${FAKE_OWNER_KEY}\n---\nBad.\n`)
  const deferred = deferredApprovals(store, () => {}, () => 7)
  deferred.add({ id: 'card1', ...card('mac:seed', `echo ${PRIVATE_WORDS}`) }, Date.now())
  const split = card(BROKEN_THREAD, `${SPLIT} | cat`)
  deferred.add({ id: 'split', ...split, input: { ...split.input, description: `use ${SPLIT}` } }, Date.now() + 1)
  deferred.add({ id: 'denied', ...card(POSTS, 'echo no') }, Date.now())
  deferred.answer('denied', 'deny', Date.now())
}

const OWNER_COMMANDS: Record<string, unknown>[] = [
  { type: 'chat', key: 'mac:seed' }, { type: 'search', query: 'find please' }, { type: 'cards' }, { type: 'notes' }, { type: 'kageletInfo', name: 'posts' },
  { type: 'permissions' }, { type: 'people' }, { type: 'settings' }, { type: 'settings-save' }, { type: 'thread', key: 'mac:seed', action: 'archive' },
  { type: 'verdict', id: 'card1', behavior: 'allow' }, { type: 'kagelet', action: 'pause', name: 'posts' }, { type: 'end', key: 'mac:seed', cut: true }, { type: 'quiesce' },
  { type: 'tell', key: 'mac:seed', text: 'say no' }, { type: 'start', text: 'say no' }, { type: 'job', id: 'far1', action: 'pause' }, { type: 'reload' },
]

describe('the socket the app and the command line use', { timeout: 150_000 }, () => {
  const at = emptyInstall(), sock = join(at.dir, 'router.sock'), open: Socket[] = []
  let hub: Awaited<ReturnType<typeof startHub>>, ownerKey = ''
  const send = (q: object) => askSocket(sock, q) as Promise<Answer>
  const ask = (type: string, more: object = {}) => send({ type, ...more, ownerKey })
  const kagelet = async (action: string) => (await ask('kagelet', { action, name: 'posts' })).text
  const namesOf = async () => { const r = await ask('jobs'); return [r.kagelets!, r.archivedKagelets!].map(rows => rows.filter(k => k.name !== 'bad').map(k => `${k.name} ${k.state}`).sort()) }

  before(async () => {
    seed(at)
    hub = await startHub(at)
    ownerKey = readFileSync(join(at.dir, 'owner.key'), 'utf8').trim()
    assert.equal(ownerKey, FAKE_OWNER_KEY)
  })
  after(async () => {
    for (const s of open) s.destroy()
    await hub?.stop()
    rmSync(at.home, { recursive: true, force: true })
  })

  test('hides a private value in the topic a message stores, before any screen reads that chat', async () => {
    assert.equal((await ask('discuss', { key: DISCUSSED, text: 'say no' })).refused, undefined)
    assert.equal(openStore(join(at.dir, 'kage.db')).topic(TOLD_THREAD), 'one two three four [secret] more')
    await ask('end', { key: TOLD_THREAD, cut: true })
  })

  test('refuses every action with no owner key or a wrong one, and changes nothing', async () => {
    for (const wrong of [{}, { ownerKey: 'c3'.repeat(32) }]) {
      for (const q of OWNER_COMMANDS) assert.deepEqual(await send({ ...q, ...wrong }), { type: q.type, refused: OWNER_ONLY })
      for (const type of ['threads', 'jobs', 'connectors']) assert.deepEqual(await send({ type, ...wrong }), { type, refused: OWNER_THREADS })
    }
    assert.deepEqual((await ask('cards')).rows!.map(c => c.id), ['card1', 'split'])
    assert.deepEqual(await namesOf(), [['posts runs'], ['old paused']])
    assert.equal(JSON.stringify((await ask('threads')).rows).includes('"archived"'), false)
    const reader = { readToken: readToken(ownerKey) }
    assert.equal((await send({ type: 'threads', ...reader })).rows!.length, 6)
    assert.equal((await send({ type: 'cards', ...reader })).refused, OWNER_ONLY)
  })

  test('masks a secret, the owner key and a thread token in what it sends to the app', async () => {
    ownerNotes(openStore(join(at.dir, 'kage.db'))).add(`note ${PRIVATE_WORDS}`, Date.now())
    const previews = (await ask('threads')).rows!.map(r => r.preview)
    assert.equal(previews.length, 6)
    assert.ok(previews.includes('The build is done and here is the key you asked for: [secret] which opens the doors to the'), previews.join())
    const seen = [
      ...previews, await ask('chat', { key: 'mac:seed' }), await ask('chat', { key: HOME_THREAD }), await ask('search', { query: 'find please' }),
      await ask('cards'), await ask('notes'), await ask('kageletInfo', { name: 'posts' }),
    ]
    for (const answer of seen) {
      const text = JSON.stringify(answer)
      assert.match(text, /\[secret\]/)
      assert.deepEqual(PRIVATE.filter(p => text.includes(p)), [], text)
    }
    const rows = JSON.stringify([await ask('connectors'), await ask('settings')])
    assert.match(rows, /"name":"jev"/)
    assert.deepEqual(PRIVATE.filter(p => rows.includes(p)), [], rows)
  })

  test('hides a private value in thread, job, kagelet and card rows before any cut', async () => {
    const threads = (await ask('threads')).rows!, jobs = await ask('jobs'), cards = (await ask('cards')).rows!
    assert.deepEqual(leaked(threads), [])
    assert.deepEqual(leaked(jobs), [])
    assert.deepEqual(leaked(cards), [])
    const row = (key: string) => threads.find(r => r.key === key)!
    assert.equal(row(BROKEN_THREAD).preview, '[secret] is in place')
    assert.equal(row(BROKEN_THREAD).place, 'chat about [secret]')
    assert.equal(row(LONG_THREAD).topic, 'stored [secret] earlier')
    assert.match(String(row('mac:seed').topic), /\[secret\]/)
    const store = openStore(join(at.dir, 'kage.db'))
    for (const key of ['mac:seed', BROKEN_THREAD]) assert.deepEqual(leaked(store.topic(key)), [])
    assert.equal(cards.find(c => c.id === 'split')!.title, 'use [secret]')
    assert.equal(jobs.jobs!.find(j => j.id === 'priv2')!.prompt, 'say [secret]')
    assert.match(JSON.stringify(jobs.kagelets), /saw \[secret\]/)
    assert.match(JSON.stringify(jobs.kagelets), /a look at \[secret\]/)
  })

  test('returns a seeded private value on no screen, and shows every row field marked hide with it hidden', async () => {
    const stored = openStore(join(at.dir, 'kage.db'))
    await ask('thread', { key: BROKEN_THREAD, action: 'rename', title: `about ${SECRET}` })
    const jobs = await ask('jobs')
    const rows: Record<string, Row[]> = { thread: (await ask('threads')).rows!, job: jobs.jobs!, kagelet: [...jobs.kagelets!, ...jobs.archivedKagelets!], card: (await ask('cards')).rows! }
    for (const [kind, fields] of Object.entries<Record<string, string>>(ROW_FIELDS)) {
      assert.deepEqual(leaked(rows[kind]), [], kind)
      for (const field of Object.keys(fields).filter(f => fields[f] === 'hide')) assert.match(JSON.stringify(rows[kind]!.map(r => r[field] ?? '')), /\[secret\]/, `${kind}.${field}`)
    }
    for (const key of [CUT_THREAD, BROKEN_THREAD]) assert.deepEqual(leaked(stored.topic(key)), [])
  })

  test('hides a private value in a new chat title and its topic, and stores neither', async () => {
    const { key } = await ask('start', { text: `say no to ${FAKE_OWNER_KEY} today` })
    const store = openStore(join(at.dir, 'kage.db'))
    assert.deepEqual(leaked([store.topic(key as string), store.conversation(key as string)!.place]), [])
    assert.match(store.conversation(key as string)!.place, /^say no to \[secret\]/)
    await hub.said('echo: say no', 30_000, key as string)
    await ask('end', { key, cut: true })
  })

  test('answers with the same thread, job and kagelet rows', async () => {
    const { topic, lastSeen, replyAt, ...thread } = (await ask('threads')).rows!.find(r => r.key === 'mac:seed')!
    assert.deepEqual(thread, { key: 'mac:seed', place: 'the app', connector: 'mac', state: 'closed', preview: '[secret] [secret]' })
    assert.deepEqual([typeof topic, typeof lastSeen, typeof replyAt], ['string', 'number', 'number'])
    const rows = await ask('jobs')
    assert.deepEqual(rows.jobs!.map(j => [j.id, j.key, j.place, j.paused]).sort(), [['far1', 'mac:seed', 'the app', false], ['hang1', 'mac:seed', 'the app', false], ['kagelet-posts', POSTS, 'posts (kagelet)', false], ['priv1', 'mac:seed', 'the app', false], ['priv2', 'mac:seed', 'the app', false], ['field1', BROKEN_THREAD, 'chat about [secret]', false]].sort())
    assert.deepEqual(rows.kagelets!.filter(k => k.name !== 'bad').map(k => [k.name, k.state, k.key, k.link, k.archived]), [['posts', 'runs', POSTS, 'kage:app/posts', undefined]])
    assert.deepEqual(rows.archivedKagelets!.map(k => [k.name, k.state, k.key, typeof k.archived]), [['old', 'paused', OLD, 'number']])
  })

  test('acts on a thread and a card, and names the kagelets that post in a thread', async () => {
    assert.equal((await ask('thread', { key: 'mac:seed', action: 'rename', title: 'Seed chat' })).text, 'renamed to "Seed chat"')
    assert.equal((await ask('threads')).rows!.find(r => r.key === 'mac:seed')!.title, 'Seed chat')
    await ask('thread', { key: HOME_THREAD, action: 'archive' })
    const { refused } = await ask('thread', { key: HOME_THREAD, action: 'delete' })
    assert.equal(refused, 'kagelets post in this thread: posts, old. Archive or remove them first.')
    assert.equal((await ask('verdict', { id: 'card1', behavior: 'deny' })).ok, true)
    assert.equal((await ask('verdict', { id: 'card1', behavior: 'deny' })).refused, 'that card is already answered or gone')
  })

  test('acts on a kagelet, and answers each action in the same words', async () => {
    assert.equal(await kagelet('unhold'), 'Lifted 1 deny hold on posts. It may ask about those steps again.')
    assert.equal(await kagelet('unhold'), 'posts has no deny holds.')
    assert.equal(await kagelet('run'), 'posts is running now. Its report shows in the list when it ends.')
    assert.equal(await kagelet('pause'), 'posts is paused within a minute. Its file stays; resume it to run it again.')
    assert.deepEqual(await namesOf(), [['posts paused'], ['old paused']])
    assert.equal(await kagelet('resume'), 'posts runs again within a minute, from its next scheduled time.')
    assert.equal(await kagelet('archive'), 'posts is archived and paused. Its file stays; restore it to bring it back.')
    assert.deepEqual(await namesOf(), [[], ['old paused', 'posts paused']])
    assert.equal(await kagelet('restore'), 'posts is back in the list, still paused. Resume it to run it again.')
    assert.deepEqual(await namesOf(), [['posts paused'], ['old paused']])
  })

  test('marks a running chat, and quiesce names only work worth waiting for', async () => {
    await ask('tell', { key: 'mac:fresh-one', text: 'say no' })
    const started = await ask('start', { text: 'say fresh' })
    await hub.said('echo: say fresh', 30_000, started.key as string)
    await ask('tell', { key: 'mac:seed', text: 'PLEASE-HANG' })
    await ask('job', { id: 'hang1', action: 'run' })
    await ask('tell', { key: POSTS, text: 'PLEASE-HANG' })
    const running = async () => { const r = await ask('jobs'); return [r.jobs!, r.kagelets!, r.archivedKagelets!].map(rows => rows.filter(x => x.running).map(x => x.id ?? x.name)) }
    const working = async () => ((await ask('board')).live as Row[]).filter(l => l.state === 'busy').length === 3
    await until('three busy sessions', 20_000, working, hub.log)
    await until('the running marks', 20_000, async () => JSON.stringify(await running()) === '[["hang1"],["posts"],[]]', hub.log)
    const terminal = createConnection(sock)
    open.push(terminal)
    const held = await new Promise<string>(done => { terminal.once('data', b => done(String(b))); terminal.write(`${JSON.stringify({ type: 'hold', key: HOME_THREAD, pid: process.pid, ownerKey })}\n`) })
    assert.match(held, /"id":/)
    const busy = (await ask('quiesce')).waiting!
    assert.deepEqual(busy.map(w => `${w.key} ${w.why}`).sort(), [`${POSTS} busy`, 'mac:seed busy', 'mac:seed#side-job-hang1 busy'])
    const stopped = (await ask('end', { key: 'mac:seed', cut: true })).text!
    assert.match(stopped, /^Stopped now: the turn in progress was cut\./)
    assert.deepEqual(leaked(stopped), [])
    assert.equal(stopped.includes(FAKE_OWNER_KEY.slice(0, 8)), false, stopped)
  })
})

async function fakeBridge() {
  const me: { id?: string } = {}
  const server = createServer((req, res) => res.setHeader('content-type', 'application/json').end(JSON.stringify(req.url === '/api/sessions/default/me' ? me : {})))
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  return { me, url: `http://127.0.0.1:${port}`, close: () => { server.closeAllConnections(); server.close() } }
}

test('learns which WhatsApp chat is the owner\'s after the socket opens, and then keeps it', { timeout: 100_000 }, async () => {
  const at = emptyInstall(), waha = await fakeBridge(), key = 'whatsapp:owner-test@c.us', chat = 'wa:owner-test@c.us'
  const whatsapp = { wahaUrl: waha.url, hookPort: await freePort(), checkMinutes: 1440 }
  writeFileSync(join(at.dir, 'config.json'), JSON.stringify({ version: 1, autoUpdate: false, report: { enabled: false }, connectors: { whatsapp } }), { mode: 0o600 })
  writeFileSync(join(at.dir, 'secrets.json'), JSON.stringify({ waha: { WAHA_API_KEY: 'fake-waha', WHATSAPP_HOOK_HMAC_KEY: 'fake-hmac' } }), { mode: 0o600 })
  const store = openStore(join(at.dir, 'kage.db'))
  seedChats(at, store, [{ key: chat, session: '33333333-3333-4333-8333-333333333333', reply: 'hello' }])
  const hub = await startHub(at)
  try {
    const ownerKey = readFileSync(join(at.dir, 'owner.key'), 'utf8').trim()
    const archive = () => askSocket(join(at.dir, 'router.sock'), { type: 'thread', key: chat, action: 'archive', ownerKey }) as Promise<Answer>
    assert.equal((await archive()).text, 'archived', key)
    waha.me.id = 'owner-test@c.us'
    await until('the owner chat refused', 20_000, async () => (await archive()).refused === 'the main chat cannot be archived', hub.log)
  } finally {
    await hub.stop()
    waha.close()
    rmSync(at.home, { recursive: true, force: true })
  }
})
