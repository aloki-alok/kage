import { MAX_ATTACHMENTS } from '../../core/app-contract.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dispatcher } from '../../core/sessions.ts'
import type { Task } from '../../core/task.ts'
import type { ToSession } from '../protocol.ts'
import { askSocket } from '../hub-client.ts'
import { linkToken } from '../owner-key.ts'
import { listenForSessions } from '../session-link.ts'

const KEY = 'a1'.repeat(32)
const owned = (m: object) => JSON.stringify({ ...m, ownerKey: KEY })
const linked = (key: string) => JSON.stringify({ type: 'hello', key, linkToken: linkToken(KEY, key) })

const task = (content: string): Task => ({ type: 'task', content, fromOwner: true, meta: { channel: 'C1', thread_ts: '5.5', place: '#g', permalink: '' }, origin: { channel: 'C1', ts: '5.5' } })
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 10)) }

test('kage config reload: the socket answers with what the hub did with the settings file', async t => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const answers = [{ changed: ['KAGE_TEAMMATES: added UTEST0002'], restart: ['KAGE_NAME'], count: 1 }, { refused: 'KAGE_TEAMMATES has "priya"' }]
  let asked = 0
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, reload: () => answers[asked++]! })
  t.after(() => server.close())
  await until(() => server.listening)
  const ask = async () => {
    const c = connect(sock)
    let reply = ''
    c.on('data', b => { reply += b })
    c.write(owned({ type: 'reload' }) + '\n')
    await until(() => reply.includes('\n'))
    c.destroy()
    return JSON.parse(reply || 'null')
  }
  assert.deepEqual(await ask(), { type: 'reload', changed: ['KAGE_TEAMMATES: added UTEST0002'], restart: ['KAGE_NAME'], count: 1 })
  assert.deepEqual(await ask(), { type: 'reload', refused: 'KAGE_TEAMMATES has "priya"' })
  assert.equal(asked, 2)
})

test('the board says when the usage limit paused Kage, and carries the limit counts', async t => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  let paused: { until: number; held: number } | undefined = { until: 5000, held: 2 }
  const counts = { limitHits: 1, held: 2, replays: 0, replayFailures: 0 }
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, paused: () => paused, limitCounts: () => counts })
  t.after(() => server.close())
  await until(() => server.listening)
  const ask = async () => {
    const c = connect(sock)
    let reply = ''
    c.on('data', b => { reply += b })
    c.write(owned({ type: 'board' }) + '\n')
    await until(() => reply.includes('\n'))
    c.destroy()
    return JSON.parse(reply || 'null')
  }
  assert.deepEqual(await ask(), { type: 'board', live: [], waiting: [], held: [], max: 2, paused: { until: 5000, held: 2 }, limitCounts: counts })
  paused = undefined
  assert.deepEqual(await ask(), { type: 'board', live: [], waiting: [], held: [], max: 2, limitCounts: counts })
})

test('kage restart and stop ask the hub to drain, and hear which threads they wait on', async t => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const waits = [[{ key: 'C1:5.5', why: 'busy' }], []]
  let asked = 0
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, quiesce: () => waits[asked++]! })
  t.after(() => server.close())
  await until(() => server.listening)
  const ask = async () => {
    const c = connect(sock)
    let reply = ''
    c.on('data', b => { reply += b })
    c.write(owned({ type: 'quiesce' }) + '\n')
    await until(() => reply.includes('\n'))
    c.destroy()
    return JSON.parse(reply || 'null')
  }
  assert.deepEqual(await ask(), { type: 'quiesce', waiting: [{ key: 'C1:5.5', why: 'busy' }] })
  assert.deepEqual(await ask(), { type: 'quiesce', waiting: [] })
  assert.equal(asked, 2)
})

test('kage stop <thread> asks the hub to end one session, after its turn or now', async t => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, end: (key, cut) => `${key} cut=${cut}` })
  t.after(() => server.close())
  await until(() => server.listening)
  const ask = async (m: object) => {
    const c = connect(sock)
    let reply = ''
    c.on('data', b => { reply += b })
    c.write(owned(m) + '\n')
    await until(() => reply.includes('\n'))
    c.destroy()
    return JSON.parse(reply || 'null')
  }
  assert.deepEqual(await ask({ type: 'end', key: 'C1:5.5' }), { type: 'end', text: 'C1:5.5 cut=false' })
  assert.deepEqual(await ask({ type: 'end', key: 'C1:5.5', cut: true }), { type: 'end', text: 'C1:5.5 cut=true' })
})

test('the console lists, allows and denies relay threads, and a session cannot', async () => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 3, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('B', task('b'), 0)
  d.connect('B', () => {})
  const calls: string[] = []
  const relay = (action: string, key?: string) => (calls.push(`${action} ${key ?? ''}`), { ok: true as const, keys: ['A'] })
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, relay })
  await until(() => server.listening)
  const ask = async (m: object, hello?: string) => {
    const c = connect(sock)
    let r = ''
    c.on('data', b => { r += b })
    if (hello) c.write(linked(hello) + '\n')
    c.write(owned(m) + '\n')
    await until(() => r.includes('\n'))
    c.end()
    return r ? JSON.parse(r) : undefined
  }
  assert.deepEqual(await ask({ type: 'relay', action: 'allow', key: 'A' }), { type: 'relay', ok: true, keys: ['A'] })
  assert.deepEqual(await ask({ type: 'relay', action: 'list' }), { type: 'relay', ok: true, keys: ['A'] })
  assert.equal((await ask({ type: 'relay', action: 'wipe', key: 'A' })).refused !== undefined, true)
  await ask({ type: 'relay', action: 'allow', key: 'B' }, 'B')
  assert.deepEqual(calls, ['allow A', 'list '])
  server.close()
})

async function askHub(t: { after: (cleanup: () => void) => void }, type: string, callbacks: Partial<Parameters<typeof listenForSessions>[2]>, extra: object = {}) {
  const dispatcher = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, dispatcher, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, ...callbacks })
  t.after(() => server.close())
  await until(() => server.listening)
  return askSocket<unknown>(sock, { type, ownerKey: KEY, ...extra }, 500)
}

test('a question marked watching tells the hub an app page is open, and one without the mark does not', async t => {
  let seen = 0
  await askHub(t, 'threads', { watched: () => { seen++ } }, { watching: true })
  assert.equal(seen, 1)
  await askHub(t, 'threads', { watched: () => { seen++ } })
  assert.equal(seen, 1)
})

test('a health question gets the connector lines the hub keeps in memory (#256)', async t => {
  const lines = ['email     on · last heard 2m ago']
  const rows = [{ name: 'email', on: true }]
  assert.deepEqual(await askHub(t, 'health', { health: () => lines, healthRows: () => rows }), { type: 'health', lines, rows })
})

test('a threads question gets the saved thread rows', async t => {
  const rows = [{ key: 'dm', place: 'DM with Kage', connector: 'slack', state: 'closed' as const, lastSeen: null }]
  assert.deepEqual(await askHub(t, 'threads', { threads: () => rows }), { type: 'threads', rows })
})

test('a waiting question gets the open asks', async t => {
  const rows = [{ when: '2026-11-28T03:00:00.000Z', place: '#test', thread: 'C0TEST1:2.2', what: 'Ship it?', link: 'https://x.test/a' }]
  const handled = [{ ...rows[0]!, why: 'You replied in the thread', sure: false, handledAt: '2026-11-28T04:00:00.000Z' }]
  assert.deepEqual(await askHub(t, 'waiting', { waiting: () => rows, handled: () => handled }), { type: 'waiting', rows, handled })
})

test('a jobs question gets the schedules and kagelets', async t => {
  const jobs = [{ id: 'watch', paused: false, place: 'DM with Kage', key: 'dm', fromOwner: true, recurring: true, when: 'when someone writes, until cancelled', next: null, model: null, trigger: null, blocked: [], prompt: 'Check the fixture' }]
  const kagelets = [{ name: 'broken', state: 'broken' as const, error: 'Needs front matter', tools: [], costToday: 0, avg7: 0 }]
  assert.deepEqual(await askHub(t, 'jobs', { jobRows: () => ({ jobs, kagelets }) }), { type: 'jobs', jobs, kagelets })
})

test('a connectors question gets the connector setup rows', async t => {
  const rows = [{ name: 'siri' as const, state: 'unset' as const, missing: ['siriToken'], step: 'run kage connector on siri' }]
  assert.deepEqual(await askHub(t, 'connectors', { connectors: () => rows }), { type: 'connectors', rows })
})

test('only a connected session acts as one: a holder or a socket with no hello gets no answer and changes nothing, a refused hello is cut, and a session asks for permission', async t => {
  const stopped: string[] = [], removed: string[] = [], added: string[] = []
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: k => stopped.push(k), lastActivity: () => 0, busy: () => false },
    { max: 3, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1', saved: { H: 'idH' } },
  )
  d.task('A', task('a'), 0)
  d.task('B', task('b'), 0)
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const noted: string[] = []
  const server = listenForSessions(sock, d, { ownerKey: KEY, note: text => noted.push(text),
    mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {},
    schedules: { add: (key, j) => { added.push(`${key} ${j.id}`); return undefined }, remove: (key, id) => { removed.push(`${key} ${id}`) } },
  })
  await until(() => server.listening)
  const sockets: ReturnType<typeof connect>[] = []
  t.after(() => { for (const c of sockets) c.destroy(); server.close() })
  const open = () => {
    const c = connect(sock), got: string[] = []
    sockets.push(c)
    let closed = false
    c.on('data', b => got.push(...String(b).split('\n').filter(Boolean)))
    c.on('close', () => { closed = true })
    const say = (m: object) => c.write(owned(m) + '\n')
    return { c, got, say, closed: () => closed }
  }

  const holder = open()
  holder.say({ type: 'hold', key: 'H', ownerKey: KEY })
  await until(() => holder.got.length > 0)
  holder.say({ type: 'stop', key: 'B', ownerKey: KEY })
  holder.say({ type: 'board', ownerKey: KEY })
  holder.say({ type: 'callcode', ownerKey: KEY })
  const stranger = open()
  stranger.say({ type: 'permission', id: 'p0' }); stranger.say({ type: 'note', text: 'from nobody' })
  stranger.say({ type: 'unschedule', id: 'j1' })
  stranger.say({ type: 'schedule', id: 'j2', cron: '* * * * *', prompt: 'x' })
  await new Promise(r => setTimeout(r, 100))
  assert.deepEqual(holder.got.map(l => JSON.parse(l).type), ['hold'])
  assert.deepEqual([stopped, removed, added], [[], [], []])
  assert.equal(d.verdict('p0', { type: 'task' } as unknown as ToSession), false)

  const nobody = open()
  nobody.say({ type: 'hello', key: 'nobody', linkToken: linkToken(KEY, 'nobody') })
  await until(() => nobody.closed())
  assert.ok(nobody.closed())

  const session = open()
  session.say({ type: 'hello', key: 'A', linkToken: linkToken(KEY, 'A') })
  session.say({ type: 'note', text: 'from the session' }); session.say({ type: 'permission', id: 'p1' })
  await until(() => d.verdict('p1', { type: 'verdict' } as unknown as ToSession))
  await until(() => session.got.length > 1)
  assert.deepEqual(session.got.map(l => JSON.parse(l).type), ['task', 'verdict'])

  assert.deepEqual(noted, ['from the session'])
  const code = open()
  code.say({ type: 'callcode', ownerKey: KEY })
  await until(() => code.got.length > 0)
  assert.deepEqual(JSON.parse(code.got[0]!), { type: 'callcode', refused: 'voice is off' })
})

test('every file on a message reaches the chat, up to the most a person can attach', async t => {
  const files = Array.from({ length: MAX_ATTACHMENTS }, (_, i) => `saved/${i}.png`), got: string[][] = []
  await askHub(t, 'tell', { tell: (_key, _text, _where, saved) => { got.push(saved ?? []); return { ok: true } } }, { ownerKey: KEY, key: 'dm', text: 'look', files: files.join(',') })
  assert.deepEqual(got, [files])
})

test('the health answer carries a usage limit pause, so the app can say it in the open chat', async t => {
  assert.deepEqual(await askHub(t, 'health', { paused: () => ({ until: 9_000, held: 2 }) }), { type: 'health', lines: [], rows: [], paused: { until: 9_000, held: 2 } })
})

test('a coding agent has its own requests, which carry its name and need the key of the owner', async t => {
  const got: unknown[] = []
  const hub = { agents: { start: (...a: unknown[]) => { got.push(a); return { ok: true as const, key: 'mac:agent-codex-1' } }, tell: (...a: unknown[]) => { got.push(a); return { ok: true as const, key: 'mac:agent-codex-1' } } } }
  assert.deepEqual(await askHub(t, 'agent', hub, { ownerKey: KEY, action: 'start', agent: 'codex', text: 'hi' }), { type: 'agent', ok: true, key: 'mac:agent-codex-1' })
  assert.deepEqual(await askHub(t, 'agent', hub, { ownerKey: KEY, action: 'tell', agent: 'codex', key: 'mac:agent-codex-1', text: 'and?' }), { type: 'agent', ok: true, key: 'mac:agent-codex-1' })
  assert.deepEqual(got, [['codex', 'hi'], ['codex', 'mac:agent-codex-1', 'and?']])
  assert.equal(typeof (await askHub(t, 'agent', hub, { ownerKey: 'wrong', action: 'start', agent: 'codex', text: 'hi' }) as { refused?: string }).refused, 'string')
  assert.equal(got.length, 2)
})
