import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBrain } from '../brain.ts'

const FAKE = `#!${process.execPath}
const say = o => console.log(JSON.stringify(o))
const text = t => say({ type: 'stream_event', event: { delta: { text: t } } })
let turns = 0
require('node:readline').createInterface({ input: process.stdin }).on('line', l => {
  const m = JSON.parse(l)
  if (m.type === 'control_request') return process.env.DEAF ? undefined : (text('LEAK'), say({ type: 'result', subtype: 'success' }))
  const words = m.message.content
  turns++
  if (words === 'silence') return
  if (words === 'long') return text('one ')
  if (words === 'broken') return say({ type: 'result', is_error: true, result: 'no credit' })
  text('turn ' + turns + ': ' + words)
  say({ type: 'result', subtype: 'success' })
})
`

function setup(t: TestContext, over: { quietMs?: number; env?: Record<string, string> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-brain-'))
  writeFileSync(join(dir, 'claude'), FAKE)
  chmodSync(join(dir, 'claude'), 0o755)
  const brain = openBrain({ cwd: dir, model: 'm', system: 's', env: { PATH: dir, ...over.env }, quietMs: over.quietMs ?? 5_000 })
  t.after(() => { brain.forget(); rmSync(dir, { recursive: true, force: true }) })
  const all = async (words: string, signal = new AbortController().signal) => { let s = ''; for await (const d of brain.think(words, signal)) s += d; return s }
  return { brain, all }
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
