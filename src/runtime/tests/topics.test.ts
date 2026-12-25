import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { failedReader, previewReader, topicReader } from '../topics.ts'

test('a session whose transcript appears after its row gets its topic on a later look (#257 review)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-topics-'))
  const topicFor = topicReader(dir)
  assert.equal(topicFor('s1', 0), undefined)
  writeFileSync(join(dir, 's1.jsonl'), JSON.stringify({ type: 'user', message: { content: '<channel source="kage">\nTask from Sam: count the open P1s today please' } }) + '\n')
  assert.equal(topicFor('s1', 5_000), undefined, 'a miss is not read again at once')
  assert.equal(topicFor('s1', 11_000), 'count the open P1s today please')
})

test('a session that starts with the summary of an older one takes its topic from what a person asked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-topics-'))
  const line = (o: object) => `${JSON.stringify({ type: 'user', ...o })}\n`
  writeFileSync(join(dir, 's3.jsonl'), line({ message: { content: 'This session is being continued from a previous conversation' }, isCompactSummary: true }) + line({ message: { content: '<channel source="kage">\nTask from Sam: count the open P1s today please' } }))
  assert.equal(topicReader(dir)('s3', 0), 'count the open P1s today please')
})

test('the preview is the last line Kage spoke, and it follows new lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-preview-'))
  const previewOf = previewReader(dir)
  const ask = JSON.stringify({ type: 'user', message: { content: 'Task from Sam: check it' } })
  const note = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Working on it now' }] } })
  const reply = JSON.stringify({ type: 'assistant', timestamp: new Date(8000).toISOString(), message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__kage__reply', input: { text: 'Checks are green. Merging now.' } }] } })
  writeFileSync(join(dir, 's2.jsonl'), [ask, note].join('\n') + '\n')
  assert.deepEqual(previewOf('s2'), { preview: 'Working on it now', replyAt: 0 })
  writeFileSync(join(dir, 's2.jsonl'), [ask, note, reply].join('\n') + '\n')
  assert.deepEqual(previewOf('s2'), { preview: 'Checks are green. Merging now.', replyAt: 8000 })
  assert.equal(previewOf('missing'), undefined)
})

test('a session whose last step failed with nothing after it reads failed, and a recovery clears it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-failed-'))
  const failedOf = failedReader(dir)
  const ask = JSON.stringify({ type: 'user', message: { content: 'Task from Sam: check it' } })
  const step = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'false' } }] } })
  const boom = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'exit 1', is_error: true }] } })
  const reply = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Recovered and done' }] } })
  writeFileSync(join(dir, 's3.jsonl'), [ask, step, boom].join('\n') + '\n')
  assert.equal(failedOf('s3'), true)
  writeFileSync(join(dir, 's3.jsonl'), [ask, step, boom, reply].join('\n') + '\n')
  assert.equal(failedOf('s3'), undefined)
  assert.equal(failedOf('missing'), undefined)
})

test('a preview cut to length never ends in half an emoji name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-cut-'))
  const previewOf = previewReader(dir)
  const said = (id: string, text: string) => {
    writeFileSync(join(dir, `${id}.jsonl`), ['{}', JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })].join('\n') + '\n')
    return previewOf(id)?.preview
  }
  const pad = 'x'.repeat(84)
  assert.equal(said('a', `${pad} :beetle: later`), pad)
  assert.equal(said('b', `${'x'.repeat(78)} :beetle: later words`), `${'x'.repeat(78)} :beetle: la`)
  assert.equal(said('c', `${'x'.repeat(86)} at:30 later words`), `${'x'.repeat(86)} at:`)
})

test('the first look at many long chats is spread over a few looks, so it never holds the hub', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-many-')), ids = Array.from({ length: 12 }, (_, i) => `m${i}`)
  const boom = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'exit 1', is_error: true }] } })
  for (const id of ids) writeFileSync(join(dir, `${id}.jsonl`), `\n${boom}\n`)
  let now = 0
  const failedOf = failedReader(dir, () => now += 30)
  const look = () => ids.filter(id => failedOf(id)).length
  const first = look()
  assert.ok(first > 0 && first < 12, String(first))
  for (let i = 0; i < 6; i++) { now += 1_000; look() }
  now += 1_000
  assert.equal(look(), 12)
})
