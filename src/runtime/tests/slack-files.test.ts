import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, rmSync, lstatSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { saveFiles } from '../slack-files.ts'
import { MAX_FILES, type SlackFile } from '../../core/slack-files.ts'

const file = (id: string, over: Partial<SlackFile> = {}): SlackFile => ({ id, name: `${id}.txt`, filetype: 'text', mimetype: 'text/plain', size: 5, url_private: `https://files.slack.com/files-pri/T1-${id}/${id}.txt`, ...over })
const serve = (calls: { url: string; auth: string | null }[]) => (async (url: string, init?: RequestInit) => {
  calls.push({ url, auth: new Headers(init?.headers).get('authorization') })
  return new Response(`body of ${url.split('/').pop()}`, { headers: { 'content-type': 'text/plain' } })
}) as unknown as typeof fetch

describe('saveFiles', () => {
  test('downloads with the user token into the folder and lists the file by absolute path', async () => {
    const dir = mkdtempSync(`${tmpdir()}/kage-files-`), calls: { url: string; auth: string | null }[] = []
    const text = await saveFiles([file('F1')], { folder: `${dir}/files/C1_1.5`, token: 'xoxp-test', fetch: serve(calls) })
    assert.deepEqual(calls.map(c => c.auth), ['Bearer xoxp-test'])
    assert.equal(readFileSync(`${dir}/files/C1_1.5/F1-F1.txt`, 'utf8'), 'body of F1.txt')
    assert.ok(text.includes(`${dir}/files/C1_1.5/F1-F1.txt (F1.txt, text/plain, 14 B)`))
  })
  test('more than the cap downloads only the first 10 and names the rest', async () => {
    const dir = mkdtempSync(`${tmpdir()}/kage-files-`), calls: { url: string; auth: string | null }[] = []
    const text = await saveFiles(Array.from({ length: MAX_FILES + 1 }, (_, i) => file(`F${i}`)), { folder: dir, token: 't', fetch: serve(calls) })
    assert.equal(calls.length, MAX_FILES)
    assert.match(text, /Not saved: F10\.txt/)
  })
  test('an oversize file is never requested', async () => {
    const dir = mkdtempSync(`${tmpdir()}/kage-files-`), calls: { url: string; auth: string | null }[] = []
    const text = await saveFiles([file('F1', { size: 26 * 1024 * 1024 })], { folder: dir, token: 't', fetch: serve(calls) })
    assert.equal(calls.length, 0)
    assert.match(text, /F1\.txt.*25 MB/)
  })
  test('a download that returns a login page is not saved and is named', async () => {
    const dir = mkdtempSync(`${tmpdir()}/kage-files-`)
    const html = (async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch
    const text = await saveFiles([file('F1')], { folder: dir, token: 't', fetch: html })
    assert.ok(!existsSync(`${dir}/F1-F1.txt`))
    assert.match(text, /Not saved: F1\.txt \(download failed\)/)
  })
  test('no files: no request, no folder, empty text', async () => {
    const calls: { url: string; auth: string | null }[] = []
    assert.equal(await saveFiles([], { folder: '/nonexistent/x', token: 't', fetch: serve(calls) }), '')
    assert.equal(calls.length, 0)
  })
})

describe('saveFiles with files that have no id', () => {
  test('two with the same name are each saved, and keep their own path on a later look', async () => {
    const dir = mkdtempSync(`${tmpdir()}/kage-files-`), calls: { url: string; auth: string | null }[] = []
    const same = (at: string) => ({ ...file('F1'), id: undefined, name: 'report.txt', size: `body of ${at}.txt`.length, url_private: `https://files.slack.com/files-pri/T1/${at}.txt` })
    const o = { folder: dir, token: 't', fetch: serve(calls) }
    const first = await saveFiles([same('one'), same('two')], o)
    const paths = [...first.matchAll(/^- (\S+) /gm)].map(m => m[1]!)
    assert.deepEqual(paths.map(p => readFileSync(p, 'utf8')), ['body of one.txt', 'body of two.txt'])
    assert.equal(await saveFiles([same('one'), same('two')], o), first)
    assert.equal(calls.length, 2)
  })
})

describe('saveFiles with files saved before', () => {
  const folder = () => mkdtempSync(`${tmpdir()}/kage-files-`)
  const exact = (id: string, over: Partial<SlackFile> = {}) => file(id, { size: `body of ${id}.txt`.length, ...over })

  test('a file that is still as it was saved is not downloaded again, and is listed in the same words', async () => {
    const dir = folder(), calls: { url: string; auth: string | null }[] = []
    const o = { folder: dir, token: 't', fetch: serve(calls) }
    const first = await saveFiles([exact('F1')], o)
    assert.equal(await saveFiles([exact('F1')], o), first)
    assert.equal(calls.length, 1)
  })
  test('a file cut short, changed or removed on disk is downloaded again', async () => {
    const dir = folder(), calls: { url: string; auth: string | null }[] = []
    const o = { folder: dir, token: 't', fetch: serve(calls) }, path = `${dir}/F1-F1.txt`
    await saveFiles([exact('F1')], o)
    for (const harm of [() => writeFileSync(path, 'body'), () => writeFileSync(path, 'BODY OF F1.TXT'), () => rmSync(path)]) {
      await new Promise(r => setTimeout(r, 20))
      harm()
      await saveFiles([exact('F1')], o)
      assert.equal(readFileSync(path, 'utf8'), 'body of F1.txt')
    }
    assert.equal(calls.length, 4)
  })
  test('the same file in two folders is saved in each, and neither is downloaded again', async () => {
    const calls: { url: string; auth: string | null }[] = []
    const a = { folder: folder(), token: 't', fetch: serve(calls) }, b = { ...a, folder: folder() }
    for (const o of [a, b, a, b]) await saveFiles([exact('F1')], o)
    assert.equal(calls.length, 2)
    for (const o of [a, b]) assert.equal(readFileSync(`${o.folder}/F1-F1.txt`, 'utf8'), 'body of F1.txt')
  })
  test('a link put where a saved file was is replaced by the file, and what it pointed to is left alone', async () => {
    const calls: { url: string; auth: string | null }[] = []
    const o = { folder: folder(), token: 't', fetch: serve(calls) }, path = `${o.folder}/F1-F1.txt`, other = `${folder()}/other.txt`
    await saveFiles([exact('F1')], o)
    writeFileSync(other, 'BODY OF F1.TXT')
    rmSync(path)
    symlinkSync(other, path)
    await saveFiles([exact('F1')], o)
    assert.equal(calls.length, 2)
    assert.equal(readFileSync(other, 'utf8'), 'BODY OF F1.TXT')
    assert.ok(lstatSync(path).isFile())
    assert.equal(readFileSync(path, 'utf8'), 'body of F1.txt')
  })
  test('a file edited in Slack is downloaded again, even at the same size', async () => {
    const calls: { url: string; auth: string | null }[] = []
    const o = { folder: folder(), token: 't', fetch: serve(calls) }
    await saveFiles([exact('F1', { updated: 100 })], o)
    await saveFiles([exact('F1', { updated: 200 })], o)
    await saveFiles([exact('F1', { updated: 200, edit_timestamp: 300 })], o)
    assert.equal(calls.length, 3)
  })
  test('a download shorter or longer than Slack says the file is gets fetched again next time', async () => {
    const calls: { url: string; auth: string | null }[] = []
    const o = { folder: folder(), token: 't', fetch: serve(calls) }
    await saveFiles([file('F1', { size: 5000 })], o)
    await saveFiles([file('F1', { size: 5000 })], o)
    assert.equal(calls.length, 2)
  })
})

describe('saveFiles with several files', () => {
  test('downloads three at a time and lists saved and failed files in the order they were given', async () => {
    const dir = mkdtempSync(`${tmpdir()}/kage-files-`)
    let open = 0, most = 0
    const slowFirst = (async (url: string) => {
      most = Math.max(most, ++open)
      const n = Number(/F(\d)\.txt$/.exec(url)![1])
      await new Promise(r => setTimeout(r, (7 - n) * 5))
      open--
      return new Response('x', { status: n % 3 === 0 ? 500 : 200, headers: { 'content-type': 'text/plain' } })
    }) as unknown as typeof fetch
    const given = [file('F9', { url_private: 'https://example.com/F9.txt' }), ...[1, 2, 3, 4, 5, 6].map(n => file(`F${n}`))]
    const text = await saveFiles(given, { folder: dir, token: 't', fetch: slowFirst })
    assert.equal(most, 3)
    assert.deepEqual(text.split('\n').slice(1), [
      ...[1, 2, 4, 5].map(n => `- ${dir}/F${n}-F${n}.txt (F${n}.txt, text/plain, 1 B)`),
      'Not saved: F9.txt (no Slack download link), F3.txt (download failed), F6.txt (download failed)',
    ])
  })
})
