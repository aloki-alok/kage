import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dispatcher } from '../../core/sessions.ts'
import type { Task } from '../../core/task.ts'
import type { ToSession } from '../protocol.ts'
import { linkToken } from '../owner-key.ts'
import { listenForSessions, restoreHolds, routeReply } from '../session-link.ts'

const KEY = 'a1'.repeat(32)
const owned = (m: object) => JSON.stringify({ ...m, ownerKey: KEY })
const linked = (key: string) => JSON.stringify({ type: 'hello', key, linkToken: linkToken(KEY, key) })

const task = (content: string): Task => ({ type: 'task', content, fromOwner: true, meta: { channel: 'C1', thread_ts: '5.5', place: '#g', permalink: '' }, origin: { channel: 'C1', ts: '5.5' } })
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 10)) }

test('a terminal holds a thread for as long as it stays connected, then hands it back with what came meanwhile', async () => {
  const started: string[] = []
  const d = new Dispatcher<ToSession>(
    { start: k => started.push(k), stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1', saved: { A: 'id1' } },
  )
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} } })
  await until(() => server.listening)

  const c = connect(sock)
  let reply = ''
  c.on('data', b => { reply += b })
  c.write(owned({ type: 'hold', key: 'A' }) + '\n')
  await until(() => reply.includes('\n'))
  assert.deepEqual(JSON.parse(reply), { type: 'hold', id: 'id1' })

  assert.equal(d.task('A', task('while away'), 0), 'held')
  assert.deepEqual(started, [])
  c.end()
  await until(() => started.length > 0)
  assert.deepEqual(started, ['A'])

  const c2 = connect(sock)
  let r2 = ''
  c2.on('data', b => { r2 += b })
  c2.write(owned({ type: 'hold', key: 'Z' }) + '\n')
  await until(() => r2.includes('\n'))
  assert.deepEqual(JSON.parse(r2), { type: 'hold', refused: 'unknown' })
  c2.end()
  server.close()
})

test('a hold outlives a hub restart: the new hub holds the thread before any task, and the same terminal takes it back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-link-'))
  const sock = join(dir, 's.sock')
  const hub = () => {
    const started: string[] = []
    const d = new Dispatcher<ToSession>(
      { start: k => started.push(k), stop: () => {}, lastActivity: () => 0, busy: () => false },
      { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'new', saved: { A: 'id1', B: 'id2' } },
    )
    return { d, started }
  }
  const ask = async (key: string, pid: number) => {
    const c = connect(sock)
    let r = ''
    c.on('data', b => { r += b })
    c.write(owned({ type: 'hold', key, pid }) + '\n')
    await until(() => r.includes('\n'))
    return { c, reply: JSON.parse(r) }
  }

  mkdirSync(join(dir, 'held'))
  writeFileSync(join(dir, 'held', encodeURIComponent('A')), String(process.pid))
  writeFileSync(join(dir, 'held', encodeURIComponent('B')), '999999999')

  const two = hub()
  restoreHolds(dir, two.d)
  assert.equal(two.d.task('A', task('during restart'), 0), 'held')
  assert.equal(two.d.task('B', task('b'), 0), 'starting')
  const s2 = listenForSessions(sock, two.d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} } })
  await until(() => s2.listening)
  const other = await ask('A', 12345)
  assert.equal(other.reply.refused, 'held')
  other.c.end()
  const live = await ask('A', process.ppid)
  assert.equal(live.reply.refused, 'held')
  live.c.end()
  const again = await ask('A', process.pid)
  assert.equal(again.reply.id, 'id1')
  again.c.end()
  await until(() => two.started.includes('A'))
  assert.ok(!existsSync(join(dir, 'held', 'A')))
  s2.close()
})

test("a session's schedule always lands in its own thread, whatever key the message names", async () => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('A', task('a'), 0)
  const added: string[] = []
  const removed: string[] = []
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY,
    mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {},
    schedules: { add: (key, j) => { added.push(`${key} ${j.id} ${j.cron} lane=${j.lane} model=${j.model}`); return undefined }, remove: (key, id) => { removed.push(`${key} ${id}`) } },
  })
  await until(() => server.listening)
  const c = connect(sock)
  c.write(linked('A') + '\n')
  c.write(JSON.stringify({ type: 'schedule', key: 'B', id: 'j1', cron: '*/15 * * * *', prompt: 'p', recurring: true, fromOwner: true }) + '\n')
  c.write(JSON.stringify({ type: 'schedule', key: 'B', id: 'j2', cron: '*/30 * * * *', prompt: 'p', lane: false, model: 'haiku' }) + '\n')
  c.write(JSON.stringify({ type: 'unschedule', key: 'B', id: 'j1' }) + '\n')
  try {
    await until(() => removed.length > 0)
    assert.deepEqual(added, ['A j1 */15 * * * * lane=undefined model=undefined', 'A j2 */30 * * * * lane=false model=haiku'])
    assert.deepEqual(removed, ['A j1'])
  } finally { c.end(); server.close() }
})

test("a job lane's session cannot unschedule over the socket", async () => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('C1:5.5#side-job-j1', task('a'), 0)
  const removed: string[] = []
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY,
    mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {},
    schedules: { add: () => undefined, remove: (key, id) => { removed.push(`${key} ${id}`) } },
  })
  await until(() => server.listening)
  const c = connect(sock)
  c.write(linked('C1:5.5#side-job-j1') + '\n')
  c.write(JSON.stringify({ type: 'unschedule', key: 'x', id: 'j1' }) + '\n')
  await new Promise(r => setTimeout(r, 100))
  assert.deepEqual(removed, [])
  c.end()
  server.close()
})

test('the console reads the live board and stops a quiet session over the socket, and a session cannot', async () => {
  const stopped: string[] = []
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: k => stopped.push(k), lastActivity: () => 0, busy: () => false },
    { max: 3, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('A', task('a'), 0)
  d.connect('A', () => {})
  d.task('B', task('b'), 0)
  d.connect('B', () => {})
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} } })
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
  const board = await ask({ type: 'board' })
  assert.equal(board.type, 'board')
  assert.equal(board.max, 3)
  assert.deepEqual(board.live.map((l: { key: string; state: string }) => [l.key, l.state]), [['A', 'quiet'], ['B', 'quiet']])

  assert.deepEqual(await ask({ type: 'stop', key: 'A' }), { type: 'stop', ok: true })
  assert.deepEqual(stopped, ['A'])
  assert.deepEqual(await ask({ type: 'stop', key: 'A' }), { type: 'stop', refused: 'closed' })
  await ask({ type: 'stop', key: 'B' }, 'B')
  assert.deepEqual(stopped, ['A'])
  server.close()
})

test('the console tells a thread something as the owner, and a session cannot', async () => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 3, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('B', task('b'), 0)
  d.connect('B', () => {})
  const told: [string, string][] = []
  let refuse = false
  const tell = (key: string, text: string) => refuse ? { refused: 'busy' } : key === 'A' ? (told.push([key, text]), { ok: true as const }) : { refused: 'no thread with that key' }
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, tell })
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
  assert.deepEqual(await ask({ type: 'tell', key: 'A', text: 'use the staging db' }), { type: 'tell', ok: true })
  assert.deepEqual(told, [['A', 'use the staging db']])
  assert.deepEqual(await ask({ type: 'tell', key: 'Z', text: 'hi' }), { type: 'tell', refused: 'no thread with that key' })
  assert.deepEqual(await ask({ type: 'tell', key: 'A', text: '   ' }), { type: 'tell', refused: 'empty message' })
  await ask({ type: 'tell', key: 'A', text: 'from a session' }, 'B')
  assert.deepEqual(told, [['A', 'use the staging db']])
  for (const sendId of ['m1', 'm1', 'm2']) assert.deepEqual(await ask({ type: 'tell', key: 'A', text: 'refund it', sendId }), { type: 'tell', ok: true })
  assert.equal(told.length, 3, 'the same message sent twice runs once, and a new one with the same words runs')
  refuse = true
  assert.deepEqual(await ask({ type: 'tell', key: 'A', text: 'later', sendId: 'm3' }), { type: 'tell', refused: 'busy' })
  refuse = false
  assert.deepEqual(await ask({ type: 'tell', key: 'A', text: 'later', sendId: 'm3' }), { type: 'tell', ok: true })
  assert.equal(told.length, 4, 'a refused message may be sent again')
  for (let i = 0; i < 200; i += 20) await Promise.all(Array.from({ length: 20 }, (_, n) => ask({ type: 'tell', key: 'A', text: 'more', sendId: `n${i + n}` })))
  await ask({ type: 'tell', key: 'A', text: 'refund it', sendId: 'm1' })
  assert.equal(told.length, 205, 'only the last 200 ids are kept')
  server.close()
})
test("kage say: an app on this Mac posts the owner's words, and a session cannot", async () => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 3, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('B', task('b'), 0)
  d.connect('B', () => {})
  const said: unknown[] = []
  const say = async (text: string, at?: object) => (said.push([text, at]), { ok: true as const, channel: 'DTEST', ts: '9.9' })
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, say })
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
  assert.deepEqual(await ask({ type: 'say', text: ' how many signups? ' }), { type: 'say', ok: true, channel: 'DTEST', ts: '9.9' })
  assert.deepEqual(await ask({ type: 'say', text: 'and yesterday?', channel: 'CTEST2', thread_ts: '7.7' }), { type: 'say', ok: true, channel: 'DTEST', ts: '9.9' })
  assert.deepEqual(await ask({ type: 'say', text: '  ' }), { type: 'say', refused: 'empty message' })
  assert.deepEqual(await ask({ type: 'say', text: 'hi', channel: 'CTEST2' }), { type: 'say', refused: 'a reply needs both channel and thread_ts' })
  await ask({ type: 'say', text: 'from a session' }, 'B')
  assert.deepEqual(said, [['how many signups?', undefined], ['and yesterday?', { channel: 'CTEST2', thread_ts: '7.7' }]])
  server.close()
})
test('kage top runs, pauses, resumes and removes a kagelet through the manager; it cannot save one, and a session cannot act', async () => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 3, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('B', task('b'), 0)
  d.connect('B', () => {})
  const done: string[] = []
  const kagelet = async (action: string, name: string) => { done.push(`${action} ${name}`); return `${name}: ${action} done` }
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, kagelet })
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
  try {
    for (const action of ['run', 'pause', 'resume', 'remove', 'revoke']) assert.deepEqual(await ask({ type: 'kagelet', action, name: 'deploys' }), { type: 'kagelet', text: `deploys: ${action} done` })
    assert.deepEqual(await ask({ type: 'kagelet', action: 'save', name: 'deploys' }), { type: 'kagelet', refused: 'kage top runs, pauses, resumes, archives, restores or removes a kagelet, revokes the standing approval, or lifts deny holds, not save' })
    await ask({ type: 'kagelet', action: 'remove', name: 'deploys' }, 'B')
    assert.deepEqual(done, ['run deploys', 'pause deploys', 'resume deploys', 'remove deploys', 'revoke deploys'])
  } finally { server.close() }
})

test('a session socket cannot change a thread, and a caller without the owner key is refused', async () => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 3, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('B', task('b'), 0)
  d.connect('B', () => {})
  const done: string[] = []
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, thread: m => { done.push(`${String(m.action)} ${String(m.key)}`); return { text: 'ok' } } })
  await until(() => server.listening)
  const ask = async (m: string, hello?: string) => {
    const c = connect(sock)
    let r = ''
    c.on('data', b => { r += b })
    if (hello) c.write(linked(hello) + '\n')
    c.write(m + '\n')
    await until(() => r.includes('\n'))
    c.end()
    return r ? JSON.parse(r) : undefined
  }
  try {
    assert.deepEqual(await ask(owned({ type: 'thread', action: 'pin', key: 'B' })), { type: 'thread', text: 'ok' })
    assert.equal(await ask(owned({ type: 'thread', action: 'archive', key: 'B' }), 'B'), undefined)
    assert.equal((await ask(JSON.stringify({ type: 'thread', action: 'archive', key: 'B' })))?.refused !== undefined, true)
    assert.deepEqual(done, ['pin B'])
  } finally { server.close() }
})

test('a reply goes only to a conversation of its own channel: a text never reaches a voice, mail or WhatsApp session, nor they a text one', () => {
  const got: string[] = []
  const o = { mail: (k: string) => got.push(`mail ${k}`), wa: (k: string, _t: string, read?: Task[]) => got.push(`wa ${k} ${read?.length}`), voice: (k: string, t: string) => got.push(`voice ${k} ${t}`), sms: (k: string, t: string) => got.push(`sms ${k} ${t}`), gh: (k: string, t: string) => got.push(`gh ${k} ${t}`), ghtag: (k: string, t: string) => got.push(`ghtag ${k} ${t}`) }
  routeReply('voice:abc', { type: 'voice', text: 'hi' }, o)
  routeReply('mail:<a@b>', { type: 'voice', text: 'x' }, o)
  routeReply('wa:1', { type: 'voice', text: 'x' }, o)
  routeReply('voice:abc', { type: 'mail', text: 'x' }, o)
  routeReply('sms:7', { type: 'sms', text: 'open at 9' }, o)
  routeReply('wa:1', { type: 'sms', text: 'x' }, o)
  routeReply('wa:1', { type: 'wa', text: 'friday works' }, o, [{} as Task])
  routeReply('sms:7', { type: 'wa', text: 'x' }, o)
  routeReply('gh:acme/app/7', { type: 'gh', text: 'fixed' }, o)
  routeReply('sms:7', { type: 'gh', text: 'x' }, o)
  routeReply('DB:100', { type: 'ghtag', text: 'answer' }, o)
  assert.deepEqual(got, ['voice voice:abc hi', 'sms sms:7 open at 9', 'wa wa:1 1', 'gh gh:acme/app/7 fixed', 'ghtag DB:100 answer'])
})

test('connect, disconnect and the sign-in reply are the owner key only, and a session socket cannot sign an account in', async () => {
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 3, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1' },
  )
  d.task('B', task('b'), 0)
  d.connect('B', () => {})
  const done: string[] = []
  const connectFlow = {
    start: (c: unknown, redirect: unknown) => { done.push(`start ${String(c)} ${String(redirect)}`); return { url: 'https://accounts.example.test/auth' } },
    finish: async (r: { state?: string; code?: string }) => { done.push(`finish ${r.state} ${r.code}`); return { connector: 'google' as const, state: 'on' as const } },
    off: (c: string) => { done.push(`off ${c}`); return { text: `${c} is off.` } },
  }
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-link-')), 's.sock')
  const server = listenForSessions(sock, d, { ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} }, connect: connectFlow })
  await until(() => server.listening)
  const ask = async (m: string, hello?: string) => {
    const c = connect(sock)
    let r = ''
    c.on('data', b => { r += b })
    if (hello) c.write(linked(hello) + '\n')
    c.write(m + '\n')
    await until(() => r.includes('\n'))
    c.end()
    return r ? JSON.parse(r) : undefined
  }
  try {
    assert.deepEqual(await ask(owned({ type: 'connect', connector: 'google', redirect: 'http://127.0.0.1:1/oauth/callback' })), { type: 'connect', url: 'https://accounts.example.test/auth' })
    assert.deepEqual(await ask(owned({ type: 'oauth', state: 's1', code: 'c1' })), { type: 'oauth', connector: 'google', state: 'on' })
    assert.deepEqual(await ask(owned({ type: 'disconnect', connector: 'google' })), { type: 'disconnect', text: 'google is off.' })
    for (const type of ['connect', 'oauth', 'disconnect']) {
      assert.equal(await ask(owned({ type, connector: 'google' }), 'B'), undefined)
      assert.equal((await ask(JSON.stringify({ type, connector: 'google', state: 's1', code: 'c1' })))?.refused !== undefined, true, type)
    }
    assert.deepEqual(done, ['start google http://127.0.0.1:1/oauth/callback', 'finish s1 c1', 'off google'])
  } finally { server.close() }
})
