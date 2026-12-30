import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBrain } from '../brain.ts'

const FAKE = `#!${process.execPath}
const say = o => console.log(JSON.stringify(o))
const text = t => say({ type: 'stream_event', event: { delta: { text: t } } })
let turns = 0, tokens = null, model = process.argv[process.argv.indexOf('--model') + 1]
require('node:readline').createInterface({ input: process.stdin }).on('line', l => {
  const m = JSON.parse(l)
  if (m.request?.subtype === 'set_model') return (model = m.request.model)
  if (m.request?.subtype === 'set_max_thinking_tokens') return (tokens = m.request.max_thinking_tokens)
  if (m.type === 'control_request') return process.env.DEAF ? undefined : (text('LEAK'), say({ type: 'result', subtype: 'success' }))
  const words = m.message.content
  turns++
  if (words === 'silence') return
  if (words.startsWith('refused ')) { say({ type: 'assistant', error: words.slice(8) }); return say({ type: 'result', subtype: 'success', is_error: true, result: 'raw words · Please run /login' }) }
  if (words === 'offline') return setInterval(() => say({ type: 'system', subtype: 'api_retry' }), 50)
  if (words === 'mode') { text(model + ' ' + tokens + ' turn ' + turns); return say({ type: 'result', subtype: 'success' }) }
  if (words === 'slowly') { let n = 0; return void setInterval(() => ++n > 6 ? undefined : n === 6 ? say({ type: 'result', subtype: 'success' }) : text(n + ' '), 150) }
  if (words === 'long') return text('one ')
  if (words === 'counted') { text('ok'); return say({ type: 'result', usage: { input_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20, output_tokens: 7 } }) }
  if (words === 'broken') return say({ type: 'result', is_error: true, result: 'no credit' })
  text('turn ' + turns + ': ' + words)
  say({ type: 'result', subtype: 'success' })
})
`

function setup(t: TestContext, over: { quietMs?: number; env?: Record<string, string> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-brain-'))
  writeFileSync(join(dir, 'claude'), FAKE)
  chmodSync(join(dir, 'claude'), 0o755)
  const model = { now: 'm' }
  const brain = openBrain({ cwd: dir, model: () => model.now, system: 's', env: { PATH: dir, ...over.env }, quietMs: over.quietMs ?? 5_000 })
  t.after(() => { brain.forget(); rmSync(dir, { recursive: true, force: true }) })
  const all = async (words: string, signal = new AbortController().signal) => { let s = ''; for await (const d of brain.think(words, signal)) s += d; return s }
  return { brain, all, model }
}

test('one Claude remembers the whole talk', async t => {
  const { all } = setup(t)
  assert.equal(await all('hi'), 'turn 1: hi')
  assert.equal(await all('again'), 'turn 2: again')
})

test('a cut-off answer stops, and its last words never reach the next one', async t => {
  const { brain, all } = setup(t), stop = new AbortController()
  let heard = ''
  for await (const d of brain.think('long', stop.signal)) { heard += d; stop.abort() }
  assert.equal(heard, 'one ')
  assert.equal(await all('next'), 'turn 2: next')
})

test('a Claude that goes silent is an error, and the next turn gets a fresh one', async t => {
  const { all } = setup(t, { quietMs: 400 })
  await assert.rejects(all('silence'), /took too long/)
  assert.equal(await all('hi'), 'turn 1: hi')
})

test('a Claude that ignores the interrupt cannot block the next turn', async t => {
  const { brain, all } = setup(t, { quietMs: 400, env: { DEAF: '1' } }), stop = new AbortController()
  for await (const _ of brain.think('long', stop.signal)) stop.abort()
  assert.equal(await all('hi'), 'turn 1: hi')
})

test('what Claude says is wrong reaches the person', async t => {
  await assert.rejects(setup(t).all('broken'), /no credit/)
})

test('a new model answers next, keeps the talk so far, and never thinks first', async t => {
  const { all, model } = setup(t)
  assert.equal(await all('mode'), 'm 0 turn 1')
  model.now = 'other'
  assert.equal(await all('mode'), 'other 0 turn 2')
})

test('the talk counts the tokens of every answer', async t => {
  const { brain, all } = setup(t)
  await all('counted')
  await all('counted')
  assert.deepEqual(brain.used(), { answers: 2, read: 250, reused: 200, wrote: 14 })
})

test('a Claude that only retries, with no internet, is given up on', { timeout: 5_000 }, async t => {
  const { all } = setup(t, { quietMs: 400 })
  await assert.rejects(all('offline'), /took too long/)
})

test('a long answer that keeps coming is never cut', { timeout: 5_000 }, async t => {
  assert.equal(await setup(t, { quietMs: 400 }).all('slowly'), '1 2 3 4 5 ')
})

test('when Claude is signed out or its account needs attention, the caller hears what to do in the app, not a terminal command', async t => {
  const { all } = setup(t)
  await assert.rejects(all('refused authentication_failed'), /Claude is signed out\. Sign in to Claude on your computer, then call again\.$/)
  await assert.rejects(all('refused billing_error'), /account needs attention.*claude\.ai.*call again/)
  await assert.rejects(all('refused model_not_found'), /talking model.*on your computer.*Settings.*Voice.*More options.*call again/)
  await assert.rejects(setup(t, { env: { CLAUDE_CODE_OAUTH_TOKEN: 'x' } }).all('refused authentication_failed'), /refused Kage's own Claude token.*on your computer.*Settings.*Kage.*More options.*call again/)
})

test('a usage limit keeps Claude\'s own words, and an old refusal does not colour a later error', async t => {
  const { all } = setup(t)
  await assert.rejects(all('refused rate_limit'), /could not answer: raw words/)
  await assert.rejects(all('refused authentication_failed'), /signed out/)
  await assert.rejects(all('broken'), /could not answer: no credit/)
})
