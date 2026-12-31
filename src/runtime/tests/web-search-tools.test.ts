import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLedgers } from '../ledger.ts'
import { sessionTools } from '../kage-tools.ts'

type Sent = { host: string; headers: Record<string, string>; tool: string; args: Record<string, unknown> }
type Answer = (signal?: AbortSignal | null) => Response | Promise<Response>

const PARALLEL = 'search.parallel.ai', EXA = 'mcp.exa.ai'
const said = (text: string, isError = false) => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }], isError } })
const json = (text: string, isError = false): Answer => () => new Response(said(text, isError), { status: 200 })
const stream = (text: string, isError = false): Answer => () => new Response(`event: message\ndata: ${said(text, isError)}\n\n`, { status: 200 })
const status = (code: number): Answer => () => new Response('no', { status: code })
const down: Answer = () => Promise.reject(new Error('socket hang up'))

function session(answers: Record<string, Answer> | undefined, as: { kagelet?: string; dreaming?: string; dreamLessons?: () => string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-web-search-')), sent: Sent[] = [], events: string[] = []
  const webSearch = answers && (async (url: string | URL | Request, init?: RequestInit) => {
    const host = new URL(String(url)).host, { params } = JSON.parse(String(init?.body))
    sent.push({ host, headers: init?.headers as Record<string, string>, tool: params.name, args: params.arguments })
    return answers[host]!(init?.signal)
  })
  const t = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: {} as never, user: {} as never, botDm: () => 'DBOT', dir, ledgers: openLedgers(dir), send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => [],
    event: (kind, detail) => { events.push(`${kind} ${detail}`) }, ...webSearch && { webSearch }, ...as,
  })
  const tool = t.tools.find(x => x.name === 'web_search')
  const search = (more: Record<string, unknown> = {}, stopped?: AbortSignal) => tool!.run({ goal: 'the current Node.js LTS version', queries: ['nodejs LTS schedule'], ...more }, stopped)
  return { tool, search, sent, events, instructions: t.instructions }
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

test('the event log says how a search went and never what it was about', async () => {
  for (const [second, how] of [[stream('x'), /^tool web_search ok/], [status(429), /^tool web_search failed/]] as const) {
    const s = session({ [PARALLEL]: status(429), [EXA]: second })
    await s.search()
    assert.equal(s.events.length, 1)
    assert.match(s.events[0]!, how)
    assert.doesNotMatch(s.events[0]!, /node/i)
  }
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
