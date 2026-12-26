import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { speechFiles } from '../speech-files.ts'

function setup(t: TestContext) {
  const work = mkdtempSync(join(tmpdir(), 'kage-speech-')), room = join(work, 'room')
  t.after(() => rmSync(work, { recursive: true, force: true }))
  mkdirSync(join(work, 'voice'))
  writeFileSync(join(work, 'voice', 'model'), 'sound')
  execFileSync('tar', ['-cjf', join(work, 'a'), '-C', work, 'voice'])
  const archive = readFileSync(join(work, 'a')), sha256 = createHash('sha256').update(archive).digest('hex')
  const files = (get: () => Response, sizes: Record<string, number> = { model: 5 }) => speechFiles(room, { get: async () => get(), pack: { url: 'http://none', sha256, name: 'voice', sizes } })
  return { room, archive, files }
}

test('a good download is kept, and one that broke on disk counts as missing', async t => {
  const { room, archive, files } = setup(t), voice = files(() => new Response(archive))
  assert.equal(voice.here(), false)
  await voice.fetch()
  assert.equal(voice.here(), true)
  assert.deepEqual(readdirSync(room), ['speech'])
  writeFileSync(join(voice.folder, 'model'), 'so')
  assert.equal(voice.here(), false)
  await voice.fetch()
  assert.equal(voice.here(), true)
})

test('a damaged, refused, cut or incomplete download is never used and leaves nothing behind', async t => {
  const { room, archive, files } = setup(t)
  const cut = () => new Response(new ReadableStream({ start: c => { c.error(new Error('cut')) } }))
  await assert.rejects(files(() => new Response('something else')).fetch(), /damaged/)
  await assert.rejects(files(() => new Response('', { status: 404 })).fetch(), /404/)
  await assert.rejects(files(cut).fetch(), /cut/)
  await assert.rejects(files(() => new Response(archive), { model: 5, more: 1 }).fetch(), /not complete/)
  assert.deepEqual(readdirSync(room), [])
})
