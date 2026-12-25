import { test } from 'node:test'
import type { ChatCursor } from '../../core/app-contract.ts'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dispatcher } from '../../core/sessions.ts'
import type { ToSession } from '../protocol.ts'
import { readToken } from '../owner-key.ts'
import { listenForSessions } from '../session-link.ts'

const KEY = 'a1'.repeat(32)
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 10)) }

function hub(t: { after: (f: () => void) => void }) {
  const asked: [string, ChatCursor | undefined][] = []
  const verdicts: unknown[][] = []
  const typed: unknown[][] = []
  const inboxCalls: unknown[][] = []
  const d = new Dispatcher<ToSession>(
    { start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false },
    { max: 4, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'id1', saved: {} },
  )
  const sock = join(mkdtempSync(join(tmpdir(), 'kage-chat-')), 's.sock')
  const server = listenForSessions(sock, d, {
    ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} },
    start: (text, _quote, onComputer) => { typed.push(['start', onComputer]); return { ok: true, key: `mac:${text.length}` } },
    tell: (key, _text, where, _files, more) => { typed.push(['tell', more?.onComputer]); return where === 'app' ? { ok: true, key: `mac:${key}` } : { refused: 'expected private delivery' } },
    cards: () => [{ id: 'abcde', key: 'slack:C1:5.5', tool: 'Bash', preview: 'ls', at: 1, always: false, title: 'ls' }],
    notes: () => [{ at: 2, text: 'Slack is back', kind: 'notice' as const }],
    kageletInfo: name => (name === 'dials' ? { name, job: 'count dials', runs: [] } : { refused: `no kagelet is named ${name}` }),
    spend: () => ({ today: 2, turns: 3 }),
    people: () => ({ U0TEST1: 'Bo Test' }),
    verdict: (id, behavior, always, onComputer) => { verdicts.push([id, behavior, always]); typed.push(['verdict', onComputer]); return id === 'abcde' },
    inboxAct: async (c, _quote, onComputer) => { typed.push(['inbox', onComputer]); inboxCalls.push([c.thread, c.when, c.action]); return c.action === 'send' ? { text: 'Posted the draft.' } : { refused: 'gone' } },
    permissions: { list: () => [{ id: 'trust:T1', what: 'Read production: orders', source: 's' }], remove: async id => { asked.push([`removed ${id}`, undefined]); return { ok: true } } },
    search: async (query, gone) => {
      if (query === 'slow') await new Promise<void>(done => gone.addEventListener('abort', () => { asked.push(['search dropped', undefined]); done() }))
      return { hits: [{ key: 'slack:C1:5.5', session: 's1', at: 1, from: 'you', text: query }], more: false }
    },
    chat: (key, at) => { asked.push([key, at]); return { session: 's1', entries: [{ kind: 'asked', at: 1, text: 'hi' }], next: 42, from: 0 } },
  })
  t.after(() => server.close())
  const ask = async (m: object) => {
    await until(() => server.listening)
    const c = connect(sock), got: string[] = []
    c.on('data', b => got.push(...String(b).split('\n').filter(Boolean)))
    t.after(() => c.destroy())
    c.write(JSON.stringify(m) + '\n')
    await until(() => got.length > 0)
    return got[0] ? JSON.parse(got[0]) : undefined
  }
  return { sock, asked, verdicts, inboxCalls, typed, ask }
}

test('only the owner can start a private discussion and the socket returns its chat key', async t => {
  const h = hub(t)
  const request = { type: 'discuss', key: 'CTEST1:1.1', text: 'why?' }
  assert.deepEqual(await h.ask({ ...request, ownerKey: KEY }), { type: 'discuss', ok: true, key: 'mac:CTEST1:1.1' })
  assert.match((await h.ask({ ...request, readToken: readToken(KEY) }))?.refused ?? '', /owner key/)
})

test('the owner key reads one chat from a cursor, and the answer carries its entries and the next cursor', async t => {
  const h = hub(t)
  assert.deepEqual(await h.ask({ type: 'chat', ownerKey: KEY, key: 'slack:C1:5.5', after: 7 }), { type: 'chat', session: 's1', entries: [{ kind: 'asked', at: 1, text: 'hi' }], next: 42, from: 0 })
  await h.ask({ type: 'chat', ownerKey: KEY, key: 'slack:C1:5.5', after: 'soon' })
  await h.ask({ type: 'chat', ownerKey: KEY, key: 'slack:C1:5.5', before: 3 })
  assert.deepEqual(h.asked, [['slack:C1:5.5', { after: 7 }], ['slack:C1:5.5', undefined], ['slack:C1:5.5', { before: 3 }]])
})

test('older messages of a chat that moved to a new session are read from the session they are in', async t => {
  const h = hub(t)
  await h.ask({ type: 'chat', ownerKey: KEY, key: 'slack:C1:5.5', tail: 'old-1' })
  await h.ask({ type: 'chat', ownerKey: KEY, key: 'slack:C1:5.5', before: 900, session: 'old-1' })
  await h.ask({ type: 'chat', ownerKey: KEY, key: 'slack:C1:5.5', tail: 7 })
  assert.deepEqual(h.asked, [['slack:C1:5.5', { tail: 'old-1' }], ['slack:C1:5.5', { before: 900, session: 'old-1' }], ['slack:C1:5.5', undefined]])
})

test("an owner thread's read token cannot read a chat, since a transcript holds every thread's private words", async t => {
  const h = hub(t)
  assert.match((await h.ask({ type: 'chat', readToken: readToken(KEY), key: 'slack:C1:5.5' }))?.refused ?? '', /owner key/)
  assert.deepEqual((await h.ask({ type: 'chat', ownerKey: KEY })), { type: 'chat', refused: 'say which chat to read' })
  assert.deepEqual(h.asked, [])
})

test('only the owner key starts a Mac chat, and an empty one is refused before the hub sees it', async t => {
  const h = hub(t)
  assert.deepEqual(await h.ask({ type: 'start', ownerKey: KEY, text: 'hello' }), { type: 'start', ok: true, key: 'mac:5' })
  assert.deepEqual(await h.ask({ type: 'start', ownerKey: KEY, text: '  ' }), { type: 'start', refused: 'empty message' })
  assert.match((await h.ask({ type: 'start', readToken: readToken(KEY), text: 'hello' }))?.refused ?? '', /owner key/)
})

test('only the owner key lists the open approval cards and answers one, and an answer to a gone card is refused', async t => {
  const h = hub(t)
  assert.deepEqual(await h.ask({ type: 'cards', ownerKey: KEY }), { type: 'cards', rows: [{ id: 'abcde', key: 'slack:C1:5.5', tool: 'Bash', preview: 'ls', at: 1, always: false, title: 'ls' }] })
  assert.match((await h.ask({ type: 'cards', readToken: readToken(KEY) }))?.refused ?? '', /owner key/)
  assert.deepEqual(await h.ask({ type: 'verdict', ownerKey: KEY, id: 'abcde', behavior: 'allow', always: true }), { type: 'verdict', ok: true })
  assert.deepEqual(await h.ask({ type: 'verdict', ownerKey: KEY, id: 'zzzzz', behavior: 'deny' }), { type: 'verdict', refused: 'that card is already answered or gone' })
  assert.deepEqual(await h.ask({ type: 'verdict', ownerKey: KEY, id: 'abcde', behavior: 'maybe' }), { type: 'verdict', refused: 'answer allow or deny' })
  assert.match((await h.ask({ type: 'verdict', readToken: readToken(KEY), id: 'abcde', behavior: 'allow' }))?.refused ?? '', /owner key/)
  assert.deepEqual(h.verdicts, [['abcde', 'allow', true], ['zzzzz', 'deny', undefined]])
})

test('only the owner key sends or skips an inbox draft by thread and time', async t => {
  const h = hub(t)
  assert.deepEqual(await h.ask({ type: 'inbox', ownerKey: KEY, thread: 'C1:1.1', when: '2026-12-09T08:00:00.000Z', action: 'send' }), { type: 'inbox', text: 'Posted the draft.' })
  assert.deepEqual(await h.ask({ type: 'inbox', ownerKey: KEY, thread: 'C1:1.1', when: '2026-12-09T08:00:00.000Z', action: 'skip' }), { type: 'inbox', refused: 'gone' })
  assert.deepEqual(await h.ask({ type: 'inbox', ownerKey: KEY, thread: 'C1:1.1', when: 'x', action: 'maybe' }), { type: 'inbox', refused: 'say which item, and send or skip' })
  assert.match((await h.ask({ type: 'inbox', readToken: readToken(KEY), thread: 'C1:1.1', when: 'x', action: 'send' }))?.refused ?? '', /owner key/)
  assert.deepEqual(await h.ask({ type: 'inbox', ownerKey: KEY, thread: 'C1:1.1', when: 'x', action: 'answer', text: ' ' }), { type: 'inbox', refused: 'say which item, and send or skip' })
  assert.deepEqual(h.inboxCalls, [['C1:1.1', '2026-12-09T08:00:00.000Z', 'send'], ['C1:1.1', '2026-12-09T08:00:00.000Z', 'skip']])
})

test("only the owner key reads Kage's notes to the owner", async t => {
  const h = hub(t)
  assert.deepEqual(await h.ask({ type: 'notes', ownerKey: KEY }), { type: 'notes', rows: [{ at: 2, text: 'Slack is back', kind: 'notice' }] })
  assert.match((await h.ask({ type: 'notes', readToken: readToken(KEY) }))?.refused ?? '', /owner key/)
})

test("only the owner key reads a kagelet's details, and any reader sees today's spend", async t => {
  const h = hub(t)
  assert.deepEqual(await h.ask({ type: 'kageletInfo', ownerKey: KEY, name: 'dials' }), { type: 'kageletInfo', name: 'dials', job: 'count dials', runs: [] })
  assert.deepEqual(await h.ask({ type: 'kageletInfo', ownerKey: KEY, name: 'gone' }), { type: 'kageletInfo', refused: 'no kagelet is named gone' })
  assert.match((await h.ask({ type: 'kageletInfo', readToken: readToken(KEY), name: 'dials' }))?.refused ?? '', /owner key/)
  assert.deepEqual(await h.ask({ type: 'spend', readToken: readToken(KEY) }), { type: 'spend', today: 2, turns: 3 })
})

test('only the owner key reads the names Kage knows for Slack ids', async t => {
  const h = hub(t)
  assert.deepEqual(await h.ask({ type: 'people', ownerKey: KEY }), { type: 'people', names: { U0TEST1: 'Bo Test' } })
  assert.match((await h.ask({ type: 'people', readToken: readToken(KEY) }))?.refused ?? '', /owner key/)
})

test('only the owner key searches messages: a session with the read token learns nothing from a search', async t => {
  const h = hub(t)
  assert.deepEqual((await h.ask({ type: 'search', ownerKey: KEY, query: 'walnut' }))?.hits.map((x: { text: string }) => x.text), ['walnut'])
  const refused = await h.ask({ type: 'search', readToken: readToken(KEY), query: 'walnut' })
  assert.match(refused?.refused ?? '', /owner key/)
  assert.equal(refused?.hits, undefined)
})

test('only the owner key lists or removes standing permissions', async t => {
  const h = hub(t)
  assert.equal((await h.ask({ type: 'permissions', ownerKey: KEY }))?.rows.length, 1)
  for (const request of [{ type: 'permissions' }, { type: 'permission-remove', id: 'trust:T1' }]) {
    const refused = await h.ask({ ...request, readToken: readToken(KEY) })
    assert.match(refused?.refused ?? '', /owner key/)
    assert.equal(refused?.rows, undefined)
  }
  assert.deepEqual(h.asked, [])
  assert.equal((await h.ask({ type: 'permission-remove', ownerKey: KEY, id: 'trust:T1' }))?.refused, undefined)
  assert.equal(h.asked.length, 1)
})

test('a search whose asker hangs up is told to stop', async t => {
  const h = hub(t)
  await h.ask({ type: 'search', ownerKey: KEY, query: 'walnut' })
  const c = connect(h.sock)
  c.write(JSON.stringify({ type: 'search', ownerKey: KEY, query: 'slow' }) + '\n', () => setTimeout(() => c.destroy(), 50))
  await until(() => h.asked.some(a => a[0] === 'search dropped'))
})

test('the hub hears which messages and answers came from the computer', async t => {
  const h = hub(t)
  const sent = [{ type: 'tell', key: 'mac:a1', text: 'go', via: 'app' }, { type: 'start', text: 'go' }, { type: 'verdict', id: 'abcde', behavior: 'allow' }, { type: 'inbox', thread: 'mac:a1', when: 'x', action: 'answer', text: 'yes' }]
  for (const m of sent) await h.ask({ ...m, onComputer: true, ownerKey: KEY })
  for (const m of sent) await h.ask({ ...m, ownerKey: KEY })
  await h.ask({ ...sent[0], onComputer: 'yes', ownerKey: KEY })
  assert.deepEqual(h.typed, [['tell', true], ['start', true], ['verdict', true], ['inbox', true], ['tell', undefined], ['start', undefined], ['verdict', undefined], ['inbox', undefined], ['tell', undefined]])
})
