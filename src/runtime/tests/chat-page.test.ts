import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { oncePerRun, cardList, chatPage, chatReader, earlierPage, noteList, refsIn } from '../chat-page.ts'
import { appToken, linkToken, readToken } from '../owner-key.ts'

const said = (text: string) => JSON.stringify({ type: 'user', message: { content: text } }) + '\n'
const texts = (p: ReturnType<typeof chatPage>) => p.entries.map(e => 'text' in e ? e.text : '')
const none = (s: string) => s

test('a page from a cursor holds only the lines written after it, and a half-written line waits for the next page', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-chat-')), 's.jsonl')
  writeFileSync(file, said('one') + said('two'))
  const first = chatPage(file, undefined, none)
  assert.deepEqual(texts(first), ['one', 'two'])
  appendFileSync(file, said('three') + '{"type":"user","mess')
  const second = chatPage(file, first.next, none)
  assert.deepEqual(texts(second), ['three'])
  assert.deepEqual(texts(chatPage(file, second.next, none)), [])
})

test('a page after a cursor keeps a line over 1 MB, so a big screenshot result still reaches its step', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-chat-')), 's.jsonl')
  writeFileSync(file, said('one'))
  const first = chatPage(file, undefined, none)
  appendFileSync(file, said('y'.repeat(1_200_000)) + said('after'))
  assert.deepEqual(chatPage(file, first.next, none).entries.length, 2)
})

test('a first page reads only the newest part of a long transcript, and a cursor past the end starts over from there', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-chat-')), 's.jsonl')
  writeFileSync(file, said('x'.repeat(2_000_000)) + said('newest'))
  assert.deepEqual(texts(chatPage(file, undefined, none)), ['newest'])
  assert.deepEqual(texts(chatPage(file, 10_000_000, none)), ['newest'])
  assert.deepEqual(texts(chatPage(join(file, 'missing'), undefined, none)), [])
})

test('a cut first page says where it starts, and pages before it walk back to the first line, even past a line over 1 MB', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-chat-')), 's.jsonl')
  const big = 'x'.repeat(1_100_000)
  writeFileSync(file, said('first') + said(big) + said('y'.repeat(600_000)) + said('newest'))
  const tail = chatPage(file, undefined, none)
  assert.equal(texts(tail).at(-1), 'newest')
  assert.ok(tail.from > 0)
  const seen = [...texts(tail)]
  for (let from = tail.from, pages = 0; from > 0; pages++) {
    assert.ok(pages < 5, 'the walk back stops')
    const page = earlierPage(file, from, none)
    assert.ok(page.from < from)
    seen.unshift(...texts(page))
    from = page.from
  }
  assert.deepEqual(seen.map(t => t.slice(0, 5)), ['first', 'xxxxx', 'yyyyy', 'newes'])
  assert.equal(chatPage(file, undefined, none).next, tail.next)
})

test('a first page of a short transcript starts at the first line, so the app offers nothing earlier', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kage-chat-')), 's.jsonl')
  writeFileSync(file, said('one') + '{"type":"user","mess')
  const page = chatPage(file, undefined, none)
  assert.deepEqual([texts(page), page.from, page.next], [['one'], 0, said('one').length])
})

test('a chat read through the hub hides the owner key, the tokens made from it and every saved secret, and a chat with no session yet reads as empty', () => {
  const project = mkdtempSync(join(tmpdir(), 'kage-chat-')), owner = 'b2'.repeat(32)
  const secrets = { slack: { bot: 'xyz-bot-secret-1', user: 'xyz-user-secret-2' }, waha: { WAHA_API_KEY: 'waha-secret-value-3' } }
  const leaks = [owner, readToken(owner), appToken(owner), linkToken(owner, 'K'), linkToken(owner, 'other'), ...Object.values(secrets).flatMap(Object.values)]
  writeFileSync(join(project, 's1.jsonl'), leaks.map(said).join(''))
  const read = chatReader({ project, idOf: k => k === 'K' ? 's1' : undefined, keys: () => ['K', 'other'], ownerKey: owner, secrets })
  const page = read('K')
  assert.ok('entries' in page && page.session === 's1' && page.entries.length === leaks.length)
  assert.ok(leaks.every(l => !JSON.stringify(page).includes(l)))
  assert.deepEqual(read('other'), { session: '', entries: [], next: 0, from: 0 })
})

test('a step screenshot in the transcript is saved once by content hash and rides on its result entry', () => {
  const project = mkdtempSync(join(tmpdir(), 'kage-chat-')), shots = join(project, 'files', 'shots')
  const read = chatReader({ project, shots, idOf: k => k === 'K' ? 's1' : undefined, keys: () => ['K'], ownerKey: 'a7'.repeat(32), secrets: {} })
  const data = Buffer.from('not a real png, just bytes').toString('base64')
  const name = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.png`
  const step = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'computer_look', input: {} }] } })
  const shot = (media: string, d: string) => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'look at this' }, { type: 'image', source: { type: 'base64', media_type: media, data: d } }] }] } })
  writeFileSync(join(project, 's1.jsonl'), [said('look'), step, shot('image/png', data)].join('\n') + '\n')
  const first = read('K')
  const result = first.entries.find(e => e.kind === 'result')!
  assert.equal(result.kind === 'result' && result.images, 1)
  assert.deepEqual(result.kind === 'result' && result.shots, [`shots/${name}`])
  assert.equal(readFileSync(join(shots, name)).toString(), 'not a real png, just bytes')
  assert.deepEqual(read('K').entries.find(e => e.kind === 'result'), result)
  writeFileSync(join(project, 's1.jsonl'), [said('look'), step, shot('image/svg+xml', data)].join('\n') + '\n')
  const svg = read('K', { after: 0 }).entries.find(e => e.kind === 'result')!
  assert.equal(svg.kind === 'result' && svg.images, 1)
  assert.equal(svg.kind === 'result' && 'shots' in svg, false)
  assert.equal(existsSync(join(shots, `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.svg`)), false)
})

test('a chat page carries the size of each saved picture it shows, so the app sets its box before the picture loads', () => {
  const project = mkdtempSync(join(tmpdir(), 'kage-chat-')), files = join(project, 'files'), shots = join(files, 'shots')
  const png = Buffer.alloc(40)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0)
  png.writeUInt32BE(13, 8); png.write('IHDR', 12, 'latin1'); png.writeUInt32BE(1200, 16); png.writeUInt32BE(6000, 20)
  const data = png.toString('base64')
  const name = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.png`
  const step = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'computer_look', input: {} }] } })
  const shot = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data } }] }] } })
  writeFileSync(join(project, 's1.jsonl'), [said('look'), step, shot].join('\n') + '\n')
  const read = chatReader({ project, shots, files, idOf: k => k === 'K' ? 's1' : undefined, keys: () => ['K'], ownerKey: 'a7'.repeat(32), secrets: {} })
  assert.deepEqual(read('K').files, { [`shots/${name}`]: { size: 40, width: 1200, height: 6000 } })
})

test('a rotated session names its predecessor, and pages walk back through it to the first line', () => {
  const project = mkdtempSync(join(tmpdir(), 'kage-chat-'))
  const read = chatReader({ project, idOf: k => k === 'K' ? 's-new' : undefined, keys: () => ['K'], ownerKey: 'e5'.repeat(32), secrets: {} })
  writeFileSync(join(project, 's-old.jsonl'), said('old one') + said('old two'))
  const carry = `This thread grew long, so it starts a new session. The old session's transcript is ${join(project, 's-old.jsonl')}: read it only for what the task leaves out.`
  writeFileSync(join(project, 's-new.jsonl'), said(carry) + said('new one'))
  const head = read('K')
  assert.equal(head.session, 's-new')
  assert.equal(head.prev, 's-old')
  const old = read('K', { tail: 's-old' })
  assert.equal(old.session, 's-old')
  assert.deepEqual(texts(old), ['old one', 'old two'])
  assert.equal(old.from, 0)
  assert.equal('prev' in old, false)
  const back = read('K', { before: old.next, session: 's-old' })
  assert.deepEqual(texts(back), ['old one', 'old two'])
  assert.equal(back.from, 0)
  assert.equal(read('K', { tail: '../secret' }).entries.length, 0)
  assert.equal(read('K', { tail: 's-missing' }).entries.length, 0)
})

test('a session with no carry, or a carry whose old file is gone, names no predecessor', () => {
  const project = mkdtempSync(join(tmpdir(), 'kage-chat-'))
  const read = chatReader({ project, idOf: k => k === 'K' ? 's1' : undefined, keys: () => ['K'], ownerKey: 'f6'.repeat(32), secrets: {} })
  writeFileSync(join(project, 's1.jsonl'), said('just this'))
  assert.equal('prev' in read('K'), false)
  const carry = `The old session's transcript is ${join(project, 's-gone.jsonl')}: data`
  writeFileSync(join(project, 's1.jsonl'), said(carry))
  assert.equal('prev' in read('K'), false)
})

test("the approval cards the app shows carry what the call would do, with the owner key, its tokens and every saved secret hidden, and only a kagelet's command offers always", () => {
  const owner = 'c3'.repeat(32), secrets = { slack: { bot: 'xyz-bot-secret-1' } }
  const command = `curl -H "x: ${secrets.slack.bot}" -d ${linkToken(owner, 'CTEST1:5.5')} ${readToken(owner)}`
  const kagelet = 'CTEST1:5.5#side-kagelet-dials'
  const cards = cardList({ open: () => [{ id: 'abcde', key: 'CTEST1:5.5', tool: 'Bash', input: { command, description: 'Post the dials to the webhook' }, at: 7 }, { id: 'fghij', key: kagelet, tool: 'Bash', input: { command: 'kubectl apply -f staging/web.yaml' }, at: 8 }, { id: 'kmnop', key: kagelet, tool: 'Write', input: { file_path: 'a' }, at: 9 }, { id: 'pqrst', key: 'CTEST1:5.5', tool: 'Bash', input: { command: 'git push origin main --force', description: 'Push the fix' }, at: 10 }], ownerKey: owner, secrets, placeOf: () => '#ops' })
  assert.deepEqual(cards(), [
    { id: 'abcde', key: 'CTEST1:5.5', tool: 'Bash', preview: 'curl -H "x: [secret]" -d [secret] [secret]', at: 7, always: false, title: 'Post the dials to the webhook', place: '#ops', kind: 'a web request that sends or changes' },
    { id: 'fghij', key: kagelet, tool: 'Bash', preview: 'kubectl apply -f staging/web.yaml', at: 8, always: true, title: 'kubectl apply -f staging/web.yaml', place: '#ops', kind: 'a deploy' },
    { id: 'kmnop', key: kagelet, tool: 'Write', preview: 'a\n', at: 9, always: false, title: 'a', place: '#ops' },
    { id: 'pqrst', key: 'CTEST1:5.5', tool: 'Bash', preview: 'git push origin main --force', at: 10, always: false, title: 'Push the fix', place: '#ops', kind: 'a push to a protected branch' },
  ])
})

test("Kage's notes to the owner reach the app with the owner key, its tokens and every saved secret hidden", () => {
  const owner = 'd4'.repeat(32), secrets = { slack: { bot: 'xyz-bot-secret-1' } }
  const notes = noteList({ list: () => [{ at: 3, text: `Slack token ${secrets.slack.bot} and ${readToken(owner)}, pane ${linkToken(owner, 'K')}`, kind: 'incident' as const }], keys: () => ['K'], ownerKey: owner, secrets })
  assert.deepEqual(notes(), [{ at: 3, text: 'Slack token [secret] and [secret], pane [secret]', kind: 'incident' }])
})

test('a page names every saved file it shows, so the app can size it before it loads', () => {
  const refs = refsIn([
    { kind: 'asked', at: 1, text: 'see these', files: [{ name: 'a.png', type: 'image/png', ref: 'C0TEST1_1.1/F0TEST1-a.png' }, { name: 'gone.txt', type: 'text/plain' }] },
    { kind: 'sent', at: 2, id: 't1', name: 'report.pdf', ref: 'C0TEST1_1.1/report.pdf' },
    { kind: 'sent', at: 3, id: 't2', name: 'elsewhere.pdf' },
    { kind: 'result', at: 4, of: 't3', text: '', failed: false, images: 1, shots: ['shots/s1.png'] },
    { kind: 'reply', at: 5, text: 'done' },
  ])
  assert.deepEqual(refs, ['C0TEST1_1.1/F0TEST1-a.png', 'C0TEST1_1.1/report.pdf', 'shots/s1.png'])
})

test('a card offers always only for a command that can be kept as a rule, so the button never does nothing', () => {
  const always = (command: string) => cardList({ ownerKey: 'k', secrets: {}, open: () => [{ id: 'a', key: 'C1:1#side-kagelet-watch', tool: 'Bash', input: { command }, at: 1 }] })()[0]!.always
  assert.equal(always('kubectl apply -f staging/web.yaml'), true)
  for (const command of ['kubectl apply -f "a b.yaml"', 'kubectl apply -f staging/*.yaml', 'sudo reboot', 'git push --force origin main', 'kubectl apply -f a.yaml\nrm a']) assert.equal(always(command), false, command)
})

test('the mask is built once for all the texts of one run, and again for the next run', async () => {
  let built = 0
  const hide = oncePerRun(() => { const n = ++built; return s => `${n} ${s}` })
  assert.deepEqual(Array.from({ length: 300 }, () => hide('x')).filter(s => s === '1 x').length, 300)
  await Promise.resolve()
  assert.equal(hide('x'), '2 x')
})
