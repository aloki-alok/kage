import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { engineIn, noteFiles, noteHearing, notesHeardIn, walled, type NotePart } from '../note-hearing.ts'

const packed = gzipSync('model'), sha256 = createHash('sha256').update(packed).digest('hex')
const part: NotePart = { name: 'model', url: 'http://none/model', sha256, size: 5 }
const calm = new AbortController().signal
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
  assert.equal(await h.hear(Buffer.from('ogg'), calm), 'ठीक है')
  assert.deepEqual(h.asked.map(a => a[0]), ['detect', 'transcribe'])
  assert.ok(h.asked[0]!.includes('en,hi'))
  assert.ok(h.asked[1]!.includes(join(h.dir, 'hi-mr-ur.tzf')))
  assert.equal(h.asked[1]![h.asked[1]!.indexOf('--language') + 1], 'hi')
})

test('with one language there is nothing to guess', async t => {
  const h = hearing(t, ['en'])
  await h.hear(Buffer.from('ogg'), calm)
  assert.deepEqual(h.asked.map(a => a[0]), ['transcribe'])
})

test('until the models arrive nothing is heard, and they are fetched once', async t => {
  const h = hearing(t, ['en'], { here: false })
  assert.equal(h.ready(), false)
  assert.equal(h.ready(), false)
  assert.equal(h.fetched(), 1)
  assert.equal(existsSync(join(h.dir, 'model')), false)
})

test('the program that hears strangers can read its models and nothing else, and has no network', { skip: process.platform !== 'darwin' }, async t => {
  const dir = realpathSync(room(t)), other = realpathSync(room(t)), run = promisify(execFile)
  writeFileSync(join(dir, 'model'), 'model')
  writeFileSync(join(other, 'private'), 'private')
  const inside = (program: string, ...args: string[]) => run('/usr/bin/sandbox-exec', ['-p', walled(dir, program), program, ...args], { env: {} })
  assert.equal((await inside('/bin/cat', join(dir, 'model'))).stdout, 'model')
  await assert.rejects(inside('/bin/cat', join(other, 'private')), /not permitted/)
  await assert.rejects(inside('/usr/bin/touch', join(dir, 'new')), /not permitted/)
  let calls = 0
  const server = createServer(s => { calls++; s.end() }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise(done => server.once('listening', done))
  const port = String((server.address() as AddressInfo).port)
  await run('/usr/bin/nc', ['-z', '127.0.0.1', port])
  await assert.rejects(inside('/usr/bin/nc', '-z', '127.0.0.1', port))
  assert.equal(calls, 1)
})

test('the speech program itself runs behind the wall, with none of the tokens Kage holds', { skip: process.platform !== 'darwin' }, async t => {
  const dir = realpathSync(room(t)), other = realpathSync(room(t)), read = engineIn(dir, '/bin/cat')
  const answer = JSON.stringify({ text: 'heard' })
  writeFileSync(join(dir, 'answer'), answer)
  writeFileSync(join(other, 'answer'), answer)
  assert.deepEqual(await read([join(dir, 'answer')], Buffer.alloc(0), calm), { text: 'heard' })
  await assert.rejects(read([join(other, 'answer')], Buffer.alloc(0), calm), /not permitted/)
  process.env.KAGE_TEST_TOKEN = answer
  t.after(() => { delete process.env.KAGE_TEST_TOKEN })
  await assert.rejects(engineIn(dir, '/usr/bin/printenv')(['KAGE_TEST_TOKEN'], Buffer.alloc(0), calm), { code: 1 })
})

test('files left behind by a crash are gone at the next start, and a broken folder never stops Kage', { skip: process.platform !== 'darwin' || process.arch !== 'arm64' }, async t => {
  const dir = room(t), offline = async () => { throw new Error('offline') }
  mkdirSync(join(dir, '.note-crashed'))
  mkdirSync(join(dir, '.part-crashed'))
  writeFileSync(join(dir, '.note-crashed', 'note.ogg'), 'sound')
  assert.ok(notesHeardIn(['en'], dir, offline))
  assert.deepEqual(readdirSync(dir), [])
  writeFileSync(join(dir, 'file'), '')
  assert.equal(notesHeardIn(['en'], join(dir, 'file', 'notes'), offline), undefined)
})
