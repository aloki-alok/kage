import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { voiceModel } from '../voice-model.ts'

const ANSWERS = `process.on('message', ({ id, samples }) => { if (samples[0] === 0) return; if (samples[0] < 0) process.exit(1); process.send({ id, voice: [process.pid] }) })`

function setup(t: TestContext, program = `${ANSWERS}\nprocess.on('disconnect', () => process.exit(0))\nprocess.send({ ready: true })`) {
  const room = mkdtempSync(join(tmpdir(), 'kage-voice-model-')), file = join(room, 'child.mjs'), pids = join(room, 'pids')
  writeFileSync(file, `import { appendFileSync } from 'node:fs'\nappendFileSync(${JSON.stringify(pids)}, process.pid + '\\n')\n${program}`)
  const model = voiceModel(room, { fetched: async () => 'model', program: file, loadMs: 1_500, askMs: 300 })
  t.after(() => { model.close(); rmSync(room, { recursive: true, force: true }) })
  return { model, started: () => readFileSync(pids, 'utf8').trim().split('\n').map(Number) }
}
const clip = (first: number) => new Int16Array([first, 1])
const runs = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
async function gone(pid: number) { for (let i = 0; i < 100 && runs(pid); i++) await new Promise(r => setTimeout(r, 20)); return !runs(pid) }

test('a check that never answers is stopped, and the next clip gets a fresh one', async t => {
  const { model, started } = setup(t)
  const [first] = await model.voiceOf(clip(9))
  await assert.rejects(model.voiceOf(clip(0)), /stopped/)
  assert.ok(await gone(first!))
  const [second] = await model.voiceOf(clip(9))
  assert.notEqual(second, first)
  assert.equal(started().length, 2)
})

test('a check that answers in time keeps running', async t => {
  const { model, started } = setup(t)
  await model.voiceOf(clip(9))
  await new Promise(r => setTimeout(r, 450))
  await model.voiceOf(clip(9))
  assert.equal(started().length, 1)
})

test('a check that never starts is given up on', async t => {
  const { model } = setup(t, 'setInterval(() => {}, 1000)')
  await assert.rejects(model.ready(), /stopped/)
  assert.equal(model.awake(), false)
})

test('a crash fails the clip it was reading, and the next clip works', async t => {
  const { model } = setup(t)
  await assert.rejects(model.voiceOf(clip(-9)), /stopped/)
  assert.equal((await model.voiceOf(clip(9))).length, 1)
})

test('closing and opening again at once leaves one program, and none after the last close', async t => {
  const { model, started } = setup(t)
  await model.ready()
  model.close()
  await model.ready()
  assert.ok(await gone(started()[0]!))
  assert.equal(model.awake(), true)
  assert.equal((await model.voiceOf(clip(9)))[0], started()[1])
  model.close()
  assert.ok(await gone(started()[1]!))
})
