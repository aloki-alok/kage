import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchHealth, latestAnswer, readHealth } from '../health.ts'
import { RESTART_WAIT_MS } from '../../../src/core/app-contract.ts'

test('a running hub gives the connectors it reports, and a row of the wrong shape is dropped', () => {
  const body = { type: 'health', lines: ['email on'], rows: [{ name: 'email', on: true }, { name: 'slack', on: false, extra: 1 }, { name: 7 }, null] }
  assert.deepEqual(readHealth(200, body), { kind: 'ready', connectors: [{ name: 'email', on: true }, { name: 'slack', on: false }], runner: { state: 'unknown' } })
})

test('each failure the bridge names becomes its own state, so the page says the one fix', () => {
  assert.deepEqual(readHealth(401, null), { kind: 'signed-out' })
  assert.deepEqual(readHealth(503, null), { kind: 'hub-down' })
  assert.deepEqual(readHealth(500, null), { kind: 'failed', status: 500 })
  assert.deepEqual(readHealth(200, { type: 'health' }), { kind: 'failed', status: 200 })
  assert.deepEqual(readHealth(200, null), { kind: 'failed', status: 200 })
})

test('the runner comes from real runs: unchecked, ready or failing with its fix, and an older hub that sends none is unknown, never "connected" (#838)', () => {
  const runnerOf = (runner: unknown) => { const h = readHealth(200, { rows: [], runner }); return h.kind === 'ready' ? h.runner : undefined }
  assert.deepEqual(runnerOf({ via: 'sdk', state: 'unchecked' }), { state: 'unchecked', via: 'sdk' })
  assert.deepEqual(runnerOf({ via: 'sdk', state: 'ready', at: 5 }), { state: 'ready', via: 'sdk', at: 5 })
  assert.deepEqual(runnerOf({ via: 'sdk', state: 'failing', since: 1, at: 2, cause: 'signed-out', fix: 'Sign in.', detail: 'authentication_failed' }),
    { state: 'failing', via: 'sdk', since: 1, at: 2, cause: 'signed-out', fix: 'Sign in.', detail: 'authentication_failed' })
  assert.deepEqual(runnerOf(undefined), { state: 'unknown' })
  assert.deepEqual(runnerOf({ via: 'sdk', state: 'failing', at: 2 }), { state: 'unknown' })
  assert.deepEqual(runnerOf({ via: 'cloud', state: 'ready', at: 2 }), { state: 'unknown' })
})

test('the page keeps waiting for as long as the app waits for a Kage that restarts', async t => {
  const waits: number[] = [], timeout = AbortSignal.timeout
  t.mock.method(AbortSignal, 'timeout', (ms: number) => { waits.push(ms); return timeout.call(AbortSignal, ms) })
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 503 }))
  assert.deepEqual(await fetchHealth(), { kind: 'hub-down' })
  assert.ok(waits[0]! > RESTART_WAIT_MS, `the page gives up after ${waits[0]} ms, the app after ${RESTART_WAIT_MS} ms`)
})

test('an old question that answers late does not replace the newer answer', async () => {
  const answers: ((got: string) => void)[] = [], heard: string[] = []
  const look = latestAnswer(() => new Promise<string>(done => answers.push(done)), got => { heard.push(got) })
  const old = look(), newer = look(), newest = look()
  answers[1]!('ready')
  await newer
  answers[0]!('closed')
  await old
  answers[2]!('hub-down')
  await newest
  assert.deepEqual(heard, ['ready', 'hub-down'])
})

test('a usage limit pause is read with its end, and a restart is not a pause', () => {
  const until = (paused: unknown) => { const h = readHealth(200, { rows: [], paused }); return h.kind === 'ready' ? h.pausedUntil : 'not ready' }
  assert.equal(until({ until: 5_000, held: 1 }), 5_000)
  assert.equal(until({ until: 5_000, held: 1, draining: true }), undefined)
  assert.equal(until({ until: 'soon' }), undefined)
  assert.equal(until(undefined), undefined)
})
