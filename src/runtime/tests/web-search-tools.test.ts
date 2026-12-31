import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLedgers } from '../ledger.ts'
import { sessionTools } from '../kage-tools.ts'
import { openWebSearch, type WebSearch } from '../tools/web-search-tools.ts'

type Sent = { host: string; headers: Record<string, string>; tool: string; args: Record<string, unknown> }
type Answer = (signal?: AbortSignal | null) => Response | Promise<Response>

const PARALLEL = 'search.parallel.ai', EXA = 'mcp.exa.ai'
const said = (text: string, isError = false) => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }], isError } })
const json = (text: string, isError = false): Answer => () => new Response(said(text, isError), { status: 200 })
const stream = (text: string, isError = false): Answer => () => new Response(`event: message\ndata: ${said(text, isError)}\n\n`, { status: 200 })
const status = (code: number): Answer => () => new Response('no', { status: code })
const refused = (code: number, seconds: string): Answer => () => new Response('no', { status: code, headers: { 'retry-after': seconds } })
const hangs: Answer = () => Promise.reject(new DOMException('took too long', 'TimeoutError'))
const down: Answer = () => Promise.reject(new Error('socket hang up'))

function session(answers: Record<string, Answer> | undefined, as: { kagelet?: string; dreaming?: string; dreamLessons?: () => string } = {}, shared?: WebSearch) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-web-search-')), sent: Sent[] = [], events: string[] = []
  const webSearch = shared ?? (answers && openWebSearch(async (url: string | URL | Request, init?: RequestInit) => {
    const host = new URL(String(url)).host, { params } = JSON.parse(String(init?.body))
    sent.push({ host, headers: init?.headers as Record<string, string>, tool: params.name, args: params.arguments })
    return answers[host]!(init?.signal)
  }))
  const t = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: {} as never, user: {} as never, botDm: () => 'DBOT', dir, ledgers: openLedgers(dir), send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => [],
    event: (kind, detail) => { events.push(`${kind} ${detail}`) }, ...webSearch && { webSearch }, ...as,
  })
  const tool = t.tools.find(x => x.name === 'web_search')
  const search = (more: Record<string, unknown> = {}, stopped?: AbortSignal) => tool!.run({ goal: 'the current Node.js LTS version', queries: ['nodejs LTS schedule'], ...more }, stopped)
  return { tool, search, sent, events, webSearch, instructions: t.instructions }
}

test('a search returns what the first search company found, and asks no other', async () => {
  const s = session({ [PARALLEL]: json('Node 24 is LTS https://nodejs.org'), [EXA]: stream('unused') })
  const r = await s.search()
  assert.equal(r.isError, undefined)
  assert.match(r.text, /Node 24 is LTS https:\/\/nodejs\.org/)
  assert.deepEqual(s.sent.map(x => [x.host, x.tool, x.args.objective, x.args.search_queries]), [[PARALLEL, 'web_search', 'the current Node.js LTS version', ['nodejs LTS schedule']]])
})

for (const [why, first] of Object.entries({ 'is over its limit': status(429), 'refuses inside a good answer': json('rate limit reached', true), 'is down': down, 'answers with no result': () => new Response('<html>', { status: 200 }), 'finds nothing to say': json('') })) {
  test(`when the first search company ${why}, the second one answers`, async () => {
    const s = session({ [PARALLEL]: first, [EXA]: stream('Node 24, from the second') })
    const r = await s.search()
    assert.equal(r.isError, undefined)
    assert.match(r.text, /Node 24, from the second/)
    assert.deepEqual(s.sent.map(x => [x.host, x.tool]), [[PARALLEL, 'web_search'], [EXA, 'web_search_exa']])
    assert.equal(s.sent[1]!.args.query, 'nodejs LTS schedule')
  })
}

test('an answer that comes after a progress event in the same stream is read', async () => {
  const progress = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 1 } })}\n\n`
  const s = session({ [PARALLEL]: status(429), [EXA]: () => new Response(`${progress}event: message\ndata: ${said('Node 24')}\n\n`, { status: 200 }) })
  assert.match((await s.search()).text, /Node 24/)
})

test('when both fail, the session is sent to the built-in search', async () => {
  const s = session({ [PARALLEL]: status(429), [EXA]: stream('slow down', true) })
  const r = await s.search()
  assert.equal(r.isError, true)
  assert.match(r.text, /use WebSearch/)
})

test('a query that holds a secret never leaves the computer', async () => {
  const s = session({ [PARALLEL]: json('x'), [EXA]: stream('x') })
  for (const more of [{ goal: `what is AKIA${'A1'.repeat(8)}` }, { queries: ['nodejs', `ghp_${'a1'.repeat(12)}`] }]) {
    const r = await s.search(more)
    assert.equal(r.isError, true)
    assert.match(r.text, /^refused: /)
  }
  assert.deepEqual(s.sent, [])
})

test('a step the owner stopped asks no search company, and a stop midway asks no second one', async () => {
  const stop = new AbortController()
  const s = session({ [PARALLEL]: () => { stop.abort(); return Promise.reject(new Error('aborted')) }, [EXA]: stream('x') })
  assert.equal((await s.search({}, stop.signal)).isError, true)
  assert.equal((await s.search({}, stop.signal)).isError, true)
  assert.deepEqual(s.sent.map(x => x.host), [PARALLEL])
})

test('a stop reaches a search that is still waiting for its answer', async () => {
  const stop = new AbortController()
  const s = session({ [PARALLEL]: signal => new Promise((late, no) => { signal?.addEventListener('abort', () => no(new Error('aborted'))); setTimeout(() => late(new Response(said('too late'))), 50); stop.abort() }), [EXA]: stream('x') })
  assert.match((await s.search({}, stop.signal)).text, /^stopped/)
})

test('the search company gets the words of the search and a random number, and nothing that names the owner or Kage', async () => {
  const s = session({ [PARALLEL]: status(429), [EXA]: stream('x') })
  await s.search()
  const [parallel, exa] = s.sent
  assert.deepEqual(Object.keys(parallel!.args).sort(), ['objective', 'search_queries', 'session_id'])
  assert.match(String(parallel!.args.session_id), /^[0-9a-f-]{36}$/)
  assert.deepEqual(Object.keys(exa!.args).sort(), ['numResults', 'objective', 'query'])
  for (const x of s.sent) assert.deepEqual(Object.keys(x.headers).map(h => h.toLowerCase()).sort(), ['accept', 'content-type'])
  assert.doesNotMatch(JSON.stringify(s.sent), /kage|UOWNER001/i)
})

test('a long answer is cut, and says so', async () => {
  const r = await session({ [PARALLEL]: json('a'.repeat(100_000)) }).search()
  assert.ok(r.text.length < 25_000)
  assert.match(r.text, /cut/)
})

const MINUTE = 60_000
const at = (ms: number) => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: ms }) }
const askedAt = async (s: ReturnType<typeof session>, ms: number) => { at(ms); const before = s.sent.length; const r = await s.search(); return { hosts: s.sent.slice(before).map(x => x.host), text: r.text } }

test('a search company that hangs is left alone by every session for a minute, then asked again', async t => {
  t.after(() => mock.timers.reset())
  const one = session({ [PARALLEL]: hangs, [EXA]: stream('x') })
  assert.deepEqual((await askedAt(one, 0)).hosts, [PARALLEL, EXA])
  const two = session({}, {}, one.webSearch)
  at(MINUTE - 1)
  const before = one.sent.length
  assert.equal((await two.search()).isError, undefined)
  assert.deepEqual(one.sent.slice(before).map(x => x.host), [EXA])
  assert.deepEqual((await askedAt(one, MINUTE)).hosts, [PARALLEL, EXA])
})

test('a search company that keeps failing is left alone longer each time, for an hour at most', async t => {
  t.after(() => mock.timers.reset())
  const s = session({ [PARALLEL]: down, [EXA]: stream('x') })
  let now = 0
  for (const minutes of [1, 2, 4, 8, 16, 32, 60, 60]) {
    assert.deepEqual((await askedAt(s, now)).hosts, [PARALLEL, EXA], `asked at ${now}`)
    assert.deepEqual((await askedAt(s, now + minutes * MINUTE - 1)).hosts, [EXA], `left alone ${minutes} minutes`)
    now += minutes * MINUTE
  }
})

test('an answer clears the earlier failures', async t => {
  t.after(() => mock.timers.reset())
  let first: Answer = down
  const s = session({ [PARALLEL]: () => first(), [EXA]: stream('x') })
  await askedAt(s, 0)
  first = json('back')
  assert.match((await askedAt(s, MINUTE)).text, /back/)
  first = down
  await askedAt(s, MINUTE + 1)
  assert.deepEqual((await askedAt(s, 2 * MINUTE + 1)).hosts, [PARALLEL, EXA])
})

test('searches that fail side by side count as one failure', async t => {
  t.after(() => mock.timers.reset())
  const s = session({ [PARALLEL]: status(503), [EXA]: stream('x') })
  at(0)
  await Promise.all([s.search(), s.search(), s.search()])
  assert.deepEqual((await askedAt(s, MINUTE)).hosts, [PARALLEL, EXA])
})

test('a search company that names its own wait is asked again after that wait, within the hour', async t => {
  t.after(() => mock.timers.reset())
  for (const [seconds, wait] of [['1', 1000], ['90', 90_000], ['999999', 60 * MINUTE], ['soon', MINUTE], ['-5', MINUTE]] as const) {
    const s = session({ [PARALLEL]: refused(429, seconds), [EXA]: stream('x') })
    await askedAt(s, 0)
    assert.deepEqual((await askedAt(s, wait - 1)).hosts, [EXA], seconds)
    assert.deepEqual((await askedAt(s, wait)).hosts, [PARALLEL, EXA], seconds)
  }
})

test('the longest wait a search company asks for wins over a shorter rest, and over an answer that was already on its way', async t => {
  t.after(() => mock.timers.reset())
  for (const early of [status(503), json('late but good')]) {
    let release = () => {}
    const held = new Promise<void>(go => { release = go })
    const answers: Answer[] = [async () => { await held; return early() }, refused(429, '1800')]
    const s = session({ [PARALLEL]: () => (answers.shift() ?? json('asked again'))(), [EXA]: stream('x') })
    at(0)
    const first = s.search(), second = s.search()
    await second
    release()
    await first
    assert.deepEqual((await askedAt(s, 30 * MINUTE - 1)).hosts, [EXA])
    assert.deepEqual((await askedAt(s, 30 * MINUTE)).hosts, [PARALLEL])
  }
})

test('a long wait asked for during a shorter rest makes the rest longer', async t => {
  t.after(() => mock.timers.reset())
  let release = () => {}
  const held = new Promise<void>(go => { release = go })
  const answers: Answer[] = [status(503), async () => { await held; return refused(429, '1800')() }]
  const s = session({ [PARALLEL]: () => (answers.shift() ?? json('asked again'))(), [EXA]: stream('x') })
  at(0)
  const first = s.search(), second = s.search()
  await first
  release()
  await second
  assert.deepEqual((await askedAt(s, 30 * MINUTE - 1)).hosts, [EXA])
  assert.deepEqual((await askedAt(s, 30 * MINUTE)).hosts, [PARALLEL])
})

test('one search with no answer, or one the owner stopped, does not turn a search company off', async () => {
  for (const first of [json(''), json('bad query', true), status(400)]) {
    const s = session({ [PARALLEL]: first, [EXA]: stream('x') })
    await s.search()
    await s.search()
    assert.deepEqual(s.sent.map(x => x.host), [PARALLEL, EXA, PARALLEL, EXA])
  }
  const stop = new AbortController()
  const s = session({ [PARALLEL]: () => { stop.abort(); return Promise.reject(new Error('aborted')) }, [EXA]: stream('x') })
  await s.search({}, stop.signal)
  await s.search()
  assert.deepEqual(s.sent.map(x => x.host), [PARALLEL, PARALLEL, EXA])
})

test('while both are left alone, the session is sent to the built-in search at once', async () => {
  const s = session({ [PARALLEL]: hangs, [EXA]: hangs })
  await s.search()
  const r = await s.search()
  assert.equal(r.isError, true)
  assert.match(r.text, /use WebSearch/)
  assert.equal(s.sent.length, 2)
})

test('the event log says how a search went and why a search company was skipped, and never what the search was about', async () => {
  for (const [first, why] of [[status(429), 'HTTP 429'], [hangs, 'no answer in time'], [down, 'no connection'], [json('nodejs is unknown', true), 'no result']] as const) {
    const s = session({ [PARALLEL]: first, [EXA]: stream('x') })
    await s.search()
    assert.deepEqual(s.events, [`tool web_search parallel: ${why}`, 'tool web_search ok exa'])
  }
  const s = session({ [PARALLEL]: hangs, [EXA]: status(429) })
  await s.search()
  await s.search()
  assert.deepEqual(s.events, ['tool web_search parallel: no answer in time', 'tool web_search exa: HTTP 429', 'tool web_search failed', 'tool web_search failed'])
})

test('only a session handed the search has it and is told to use it first; a kagelet and the dream have neither', () => {
  const on = session({})
  assert.ok(on.tool)
  assert.match(on.instructions, /mcp__kage__web_search/)
  for (const off of [session(undefined), session({}, { kagelet: 'calls' }), session({}, { dreaming: 'calls' }), session({}, { dreamLessons: () => '' })]) {
    assert.equal(off.tool, undefined)
    assert.doesNotMatch(off.instructions, /web_search/)
  }
})
