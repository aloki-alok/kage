import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { noteFiles, noteHearing, type NotePart } from '../note-hearing.ts'

const packed = gzipSync('model'), sha256 = createHash('sha256').update(packed).digest('hex')
const part: NotePart = { name: 'model', url: 'http://none/model', sha256, size: 5 }
function room(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-notes-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('a model is kept only when it is the exact file Kage pinned', async t => {
  const dir = room(t), files = (body: string | Buffer, status = 200) => noteFiles(dir, [part], async () => new Response(new Uint8Array(Buffer.from(body)), { status }))
  await assert.rejects(files('something else').fetch(), /damaged/)
  await assert.rejects(files('', 404).fetch(), /404/)
  assert.deepEqual(readdirSync(dir), [])
  const good = files(packed)
  assert.equal(good.here(), false)
  await good.fetch()
  assert.equal(good.here(), true)
  assert.deepEqual(readdirSync(dir), ['model'])
})

function hearing(t: TestContext, languages: ('en' | 'hi')[], { here = true, guess = 'hi' } = {}) {
  const dir = room(t), asked: string[][] = []
  let fetched = 0
  const files = { here: () => here, fetch: async () => { fetched++ } }
  const engine = async (args: string[]) => { asked.push(args); return args[0] === 'detect' ? { language: guess } : { text: ' ठीक है ' } }
  return { dir, asked, fetched: () => fetched, ...noteHearing(dir, languages, { files, engine, decode: async () => Buffer.alloc(32_000) }) }
}

test('a note is heard in the language it is in, out of the ones the owner named', async t => {
  const h = hearing(t, ['en', 'hi'])
  assert.equal(await h.hear(Buffer.from('ogg')), 'ठीक है')
  assert.deepEqual(h.asked.map(a => a[0]), ['detect', 'transcribe'])
  assert.ok(h.asked[0]!.includes('en,hi'))
  assert.ok(h.asked[1]!.includes(join(h.dir, 'hi-mr-ur.tzf')))
  assert.equal(h.asked[1]![h.asked[1]!.indexOf('--language') + 1], 'hi')
})

test('with one language there is nothing to guess', async t => {
  const h = hearing(t, ['en'])
  await h.hear(Buffer.from('ogg'))
  assert.deepEqual(h.asked.map(a => a[0]), ['transcribe'])
})

test('until the models arrive nothing is heard, and they are fetched once', async t => {
  const h = hearing(t, ['en'], { here: false })
  assert.equal(h.ready(), false)
  assert.equal(h.ready(), false)
  assert.equal(h.fetched(), 1)
  assert.equal(existsSync(join(h.dir, 'model')), false)
})
