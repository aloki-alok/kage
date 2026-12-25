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
let port = 43100 + Math.floor(Math.random() * 1500)

const row = (id: string, ago: number, o: Record<string, unknown> = {}) =>
  ({ id, timestamp: Math.floor((Date.now() - ago) / 1000), from: FRIEND, fromMe: true, source: 'app', body: `@kage job ${id}`, ...o })

async function wa(o: { rows?: object[]; markAgo?: number; fail?: boolean } = {}) {
  const store = openStore(':memory:')
  if (o.markAgo !== undefined) store.save(MARK, Date.now() - o.markAgo)
  const reads: URL[] = [], tasks: { content: string; source?: string }[] = [], told: string[] = [], spoke: number[] = [], answers: unknown[] = []
  const world = { rows: o.rows ?? [], fail: o.fail ?? false }
  mock.method(globalThis, 'fetch', async (url: string) => {
    const at = new URL(url)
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
    dir, name: 'kage', owner: 'Ryu', memory: join(dir, 'memory'),
    waha: { WHATSAPP_HOOK_HMAC_KEY: 'test-hmac', WAHA_API_KEY: 'test-key' },
    whatsapp: { wahaUrl: 'http://waha.test.invalid', hookPort },
    inbox: { take: (s, c, p) => store.take(s, c, p, Date.now()), handled: s => store.handled(s), has: s => store.has(s) }, saved: store,
    onTask: t => void tasks.push(t), notify: t => void told.push(t),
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
  return { w, store, world, reads, tasks, told, spoke, answers, hook }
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
  assert.equal(s.tasks.length, 0)
  assert.match(s.told[0]!, /did not act on 1 message of yours.*\n• 7 h ago: job g1/)
})

test('a late webhook tells the profile when the owner really wrote, and answers no card', async () => {
  const s = await wa()
  const p = row('h1', 7 * HOUR, { body: 'yes 1234' })
  await s.hook(p)
  assert.deepEqual(s.answers, [])
  assert.deepEqual(s.spoke, [p.timestamp * 1000])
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
