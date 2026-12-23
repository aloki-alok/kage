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
  if (words === 'mode') { text(model + ' ' + tokens + ' turn ' + turns); return say({ type: 'result', subtype: 'success' }) }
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
  const mode = { now: { model: 'm', thinks: true } }
  const brain = openBrain({ cwd: dir, mode: () => mode.now, system: 's', env: { PATH: dir, ...over.env }, quietMs: over.quietMs ?? 5_000 })
  t.after(() => { brain.forget(); rmSync(dir, { recursive: true, force: true }) })
  const all = async (words: string, signal = new AbortController().signal) => { let s = ''; for await (const d of brain.think(words, signal)) s += d; return s }
  return { brain, all, mode }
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

test('a new speed changes the model for the next answer and keeps the talk so far', async t => {
  const { all, mode } = setup(t)
  assert.equal(await all('mode'), 'm null turn 1')
  mode.now = { model: 'small', thinks: false }
  assert.equal(await all('mode'), 'small 0 turn 2')
  mode.now = { model: 'm', thinks: true }
  assert.equal(await all('mode'), 'm null turn 3')
})

test('a talk that starts fast does not think first', async t => {
  const { all, mode } = setup(t)
  mode.now = { model: 'small', thinks: false }
  assert.equal(await all('mode'), 'small 0 turn 1')
})

test('the talk counts the tokens of every answer', async t => {
  const { brain, all } = setup(t)
  await all('counted')
  await all('counted')
  assert.deepEqual(brain.used(), { answers: 2, read: 250, reused: 200, wrote: 14 })
})
