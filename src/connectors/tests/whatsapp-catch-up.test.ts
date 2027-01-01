import { test, mock, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWhatsApp } from '../whatsapp.ts'
import { openStore } from '../../runtime/store.ts'

const dir = mkdtempSync(join(tmpdir(), 'kage-wa-missed-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const FRIEND = '15550000002@c.us', MARK = 'whatsapp-heard-up-to', MIN = 60_000, HOUR = 60 * MIN
let port = 24000 + Math.floor(Math.random() * 1500)

const row = (id: string, ago: number, o: Record<string, unknown> = {}) =>
  ({ id, timestamp: Math.floor((Date.now() - ago) / 1000), from: FRIEND, fromMe: true, source: 'app', body: `@kage job ${id}`, ...o })

async function wa(o: { rows?: object[]; markAgo?: number; fail?: boolean; store?: ReturnType<typeof openStore>; hang?: string; takeThrows?: string } = {}) {
  const store = o.store ?? openStore(':memory:')
  if (o.markAgo !== undefined) store.save(MARK, Date.now() - o.markAgo)
  const reads: URL[] = [], tasks: { content: string; source?: string }[] = [], told: string[] = [], spoke: number[] = [], answers: unknown[] = []
  const world = { rows: o.rows ?? [], fail: o.fail ?? false, slackUp: true }
  const chatReads: string[] = []
  mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const at = new URL(url)
    if (at.pathname.startsWith('/api/default/chats/') && !at.pathname.includes('/all/')) chatReads.push(at.pathname)
    if (o.hang && at.pathname.includes(o.hang)) return new Promise<Response>((_, fail) => init?.signal?.addEventListener('abort', () => fail(init.signal!.reason)))
    if (at.pathname === '/api/default/chats/all/messages') {
      reads.push(at)
      if (world.fail) return new Response('no', { status: 500 })
      const from = Number(at.searchParams.get('offset'))
      return Response.json(world.rows.slice(from, from + Number(at.searchParams.get('limit'))))
    }
    if (at.pathname.startsWith('/api/sessions/default/me')) return Response.json({ id: FRIEND })
    return Response.json([])
  })
  const hookPort = port++
  const w = startWhatsApp({
    dir, name: 'kage', owner: 'Ryu', memory: join(dir, 'memory'), hearing: undefined,
    waha: { WHATSAPP_HOOK_HMAC_KEY: 'test-hmac', WAHA_API_KEY: 'test-key' },
    whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort },
    inbox: { take: (s, c, p) => { if (s === o.takeThrows) throw new Error('crashed'); return store.take(s, c, p, Date.now()) }, handled: s => store.handled(s), failed: () => {}, has: s => store.has(s) }, saved: store,
    onTask: t => void tasks.push(t), notify: async t => { if (world.slackUp) told.push(t); return world.slackUp },
    ownerSpoke: at => void spoke.push(at), ownerAnswer: a => void answers.push(a),
  })
  after(() => w.close())
  const hook = async (p: object) => {
    const body = JSON.stringify({ event: 'message.any', payload: p })
    for (let tries = 0; ; tries++) {
      const sent = await new Promise<boolean>(done => request({ host: '127.0.0.1', port: hookPort, path: '/waha', method: 'POST', headers: { 'x-webhook-hmac': createHmac('sha512', 'test-hmac').update(body).digest('hex') } }, r => { r.resume(); r.on('end', () => done(true)) }).on('error', () => done(false)).end(body))
      if (sent || tries > 50) break
      await new Promise(ok => setTimeout(ok, 20))
    }
    await new Promise(ok => setTimeout(ok, 50))
  }
  return { w, store, world, reads, chatReads, tasks, told, spoke, answers, hook }
}

test('the first look only remembers where to read from', async () => {
  const s = await wa({ rows: [row('a1', 10 * MIN)] })
  await s.w.catchUp()
  assert.equal(s.reads.length, 0)
  assert.equal(s.tasks.length, 0)
  assert.ok(Date.now() - (s.store.load(MARK) as number) < 5_000)
})

test("a tag of the owner's that no webhook brought runs once, and says when it was sent", async () => {
  const s = await wa({ rows: [row('b1', 10 * MIN)], markAgo: 20 * MIN })
  await s.w.catchUp()
  await s.w.catchUp()
  assert.deepEqual(s.tasks.map(t => t.source), ['wa:b1'])
  assert.match(s.tasks[0]!.content, /^\(Sent at \d{4}-\d\d-\d\dT[\d:.]+Z, while Kage was not connected\. Check it still applies/m)
  assert.deepEqual(s.told, [])
})

test('the read asks only for what the owner sent since a little before the last look', async () => {
  const s = await wa({ markAgo: 3 * HOUR })
  await s.w.catchUp()
  const asked = s.reads[0]!.searchParams
  assert.equal(asked.get('filter.fromMe'), 'true')
  assert.equal(asked.get('downloadMedia'), 'false')
  assert.ok(Math.abs(Number(asked.get('filter.timestamp.gte')) - (Date.now() - 3 * HOUR - 5 * MIN) / 1000) < 5)
})

test('a webhook that arrives after the catch-up ran the message runs nothing', async () => {
  const p = row('c1', 10 * MIN)
  const s = await wa({ rows: [p], markAgo: 20 * MIN })
  await s.w.catchUp()
  await s.hook(p)
  assert.equal(s.tasks.length, 1)
})

test('a message the webhook already brought is not caught up again', async () => {
  const p = row('d1', 2 * MIN)
  const s = await wa({ rows: [p], markAgo: 20 * MIN })
  await s.hook(p)
  await s.w.catchUp()
  assert.equal(s.tasks.length, 1)
})

test('a message the webhook brought in time is never listed as missed, however old it is by the next look', async () => {
  const p = row('d2', 2 * MIN)
  const s = await wa({ rows: [p], markAgo: 20 * MIN })
  await s.hook(p)
  p.timestamp = Math.floor((Date.now() - 2 * HOUR) / 1000)
  s.store.save('whatsapp-heard-up-to', Date.now() - 3 * HOUR)
  await s.w.catchUp()
  assert.deepEqual([s.tasks.length, s.told], [1, []])
})

test('a tag more than an hour old is listed for the owner once, and does not run', async () => {
  const p = row('e1', 7 * HOUR), q = row('e2', 6 * HOUR)
  const s = await wa({ rows: [q, p], markAgo: 8 * HOUR })
  await s.w.catchUp()
  await s.hook(p)
  await s.w.catchUp()
  assert.equal(s.tasks.length, 0)
  assert.equal(s.told.length, 1)
  assert.match(s.told[0]!, /did not act on 2 messages/)
  assert.match(s.told[0]!, /7 h ago: job e1\n• 6 h ago: job e2/)
})

test('what Kage would not have acted on is neither run nor listed', async () => {
  const s = await wa({ markAgo: 8 * HOUR, rows: [
    row('f1', 7 * HOUR, { body: 'no tag here' }), row('f2', 10 * MIN, { source: 'api' }),
    row('f3', 10 * MIN, { _data: { Message: { extendedTextMessage: { contextInfo: { isForwarded: true } } } } }),
    row('f4', 10 * MIN, { fromMe: false }), row('f5', 9 * HOUR),
  ] })
  await s.w.catchUp()
  assert.equal(s.tasks.length, 0)
  assert.deepEqual(s.told, [])
})

test('a late webhook for an old tag is listed, not run', async () => {
  const s = await wa()
  await s.hook(row('g1', 7 * HOUR))
  await s.w.catchUp()
  assert.equal(s.tasks.length, 0)
  assert.match(s.told[0]!, /did not act on 1 message of yours.*\n• 7 h ago: job g1/)
})

test('a late webhook tells the profile when the owner really wrote, and answers no card', async () => {
  const s = await wa()
  const p = row('h1', 7 * HOUR, { body: 'yes 1234' })
  await s.hook(p)
  assert.deepEqual(s.answers, [])
  assert.deepEqual(s.spoke, [p.timestamp * 1000])
  await s.w.catchUp()
  assert.equal(s.told.length, 1)
})

test('a message held for a usage limit still runs when it is replayed hours later', async () => {
  const s = await wa()
  await s.w.replay('wa:i1', JSON.stringify(row('i1', 5 * HOUR)))
  assert.equal(s.tasks.length, 1)
  assert.deepEqual(s.told, [])
})

test('a read WAHA refuses keeps the place, so the next look reads the same gap', async () => {
  const s = await wa({ rows: [row('j1', 10 * MIN)], markAgo: 30 * MIN, fail: true })
  const was = s.store.load(MARK)
  await assert.rejects(s.w.catchUp(), /500/)
  assert.equal(s.store.load(MARK), was)
  s.world.fail = false
  await s.w.catchUp()
  assert.equal(s.tasks.length, 1)
})

test('a gap longer than six days says that not all of it was read', async () => {
  const s = await wa({ markAgo: 9 * 24 * HOUR })
  await s.w.catchUp()
  assert.ok(Math.abs(Number(s.reads[0]!.searchParams.get('filter.timestamp.gte')) - (Date.now() - 6 * 24 * HOUR) / 1000) < 5)
  assert.match(s.told[0]!, /could not read everything/)
})

test('the read goes on past one page', async () => {
  const s = await wa({ markAgo: 30 * MIN, rows: [...Array.from({ length: 100 }, (_, i) => row(`k${i}`, MIN, { body: 'plain' })), row('kz', 10 * MIN)] })
  await s.w.catchUp()
  assert.deepEqual(s.tasks.map(t => t.source), ['wa:kz'])
})

test('a backlog of late webhooks makes one notice, at the next check', async () => {
  const s = await wa()
  for (const id of ['l1', 'l2', 'l3']) await s.hook(row(id, 7 * HOUR))
  assert.deepEqual(s.told, [])
  await s.w.catchUp()
  await s.w.catchUp()
  assert.equal(s.told.length, 1)
  assert.match(s.told[0]!, /did not act on 3 messages/)
})

test('a late tag heard just before the hub stopped is still listed after it starts again', async () => {
  const first = await wa()
  await first.hook(row('m1', 7 * HOUR))
  const second = await wa({ store: first.store })
  await second.w.catchUp()
  assert.match(second.told[0]!, /job m1/)
})

test('a notice Slack refused is sent at the next check, from a webhook or from the read', async () => {
  const s = await wa({ rows: [row('n1', 7 * HOUR)], markAgo: 8 * HOUR })
  await s.hook(row('n2', 6 * HOUR))
  s.world.slackUp = false
  await s.w.catchUp()
  s.world.slackUp = true
  await s.w.catchUp()
  await s.w.catchUp()
  assert.equal(s.told.length, 1)
  assert.match(s.told[0]!, /job n2[\s\S]*job n1|job n1[\s\S]*job n2/)
})

test('a crash while a fresh tag runs does not lose the old ones', async () => {
  const s = await wa({ rows: [row('o1', 7 * HOUR), row('o2', 10 * MIN)], markAgo: 8 * HOUR, takeThrows: 'wa:o2' })
  await assert.rejects(s.w.catchUp(), /crashed/)
  assert.match(s.told[0]!, /job o1/)
})

test('a WAHA that answers nothing does not hold the bridge check', { timeout: 3_000 }, async () => {
  const real = AbortSignal.timeout.bind(AbortSignal)
  mock.method(AbortSignal, 'timeout', () => real(20))
  const s = await wa({ markAgo: 30 * MIN, hang: '/chats/all/' })
  await assert.rejects(s.w.catchUp(), { name: 'TimeoutError' })
  mock.restoreAll()
})

test('a read that keeps failing is said once, and again only after it worked', async () => {
  const s = await wa({ markAgo: 30 * MIN, fail: true })
  const fails = async (times: number) => { for (let i = 0; i < times; i++) await assert.rejects(s.w.catchUp(), /500/) }
  await fails(2)
  assert.deepEqual(s.told, [])
  await fails(2)
  assert.equal(s.told.length, 1)
  assert.match(s.told[0]!, /could not read WhatsApp/)
  s.world.fail = false
  await s.w.catchUp()
  s.world.fail = true
  await fails(3)
  assert.equal(s.told.length, 2)
})

test("only the owner's requests are listed when late", async () => {
  const s = await wa()
  await s.hook(row('p0', MIN))
  await s.hook(row('p1', 7 * HOUR, { fromMe: false }))
  await s.hook(row('p2', 7 * HOUR, { body: 'see you then' }))
  await s.w.catchUp()
  assert.deepEqual(s.told, [])
})

test('a late tag never arms the stand-in', async () => {
  const s = await wa({ hang: '/chats/' })
  await s.hook(row('q1', 7 * HOUR))
  await s.hook(row('q2', MIN, { fromMe: false, body: 'hello?' }))
  assert.deepEqual(s.chatReads, [])
  assert.equal((await s.w.takeOver(FRIEND)).isError, true)
})

test('more of your messages than the read covers says there may be more', async () => {
  const s = await wa({ markAgo: 30 * MIN, rows: Array.from({ length: 2100 }, (_, i) => row(`r${i}`, MIN, { body: 'plain' })) })
  await s.w.catchUp()
  assert.equal(s.reads.length, 20)
  assert.match(s.told[0]!, /could not read everything/)
})
