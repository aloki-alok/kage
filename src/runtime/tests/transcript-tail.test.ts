import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newLines, personLines, tailLines } from '../transcript-tail.ts'

test('only complete new lines are read; a half-written line waits for the next read', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'kage-tr-')), 't.jsonl')
  writeFileSync(f, 'a\nb\npart')
  const one = newLines(f, 0)
  assert.deepEqual(one.lines, ['a', 'b'])
  appendFileSync(f, 'ial\n')
  assert.deepEqual(newLines(f, one.offset).lines, ['partial'])
  assert.deepEqual(newLines(join(f, 'missing'), 0), { lines: [], offset: 0 })
})
test('a transcript replaced by a shorter one is read again from the top', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'kage-tr-')), 't.jsonl')
  writeFileSync(f, 'long line one\nlong line two\n')
  const { offset } = newLines(f, 0)
  writeFileSync(f, 'new\n')
  assert.deepEqual(newLines(f, offset).lines, ['new'])
})
const row = (type: string, content: unknown) => JSON.stringify({ parentUuid: null, type, message: { role: type, content } })
test('the lines a person wrote come back whole and in order, whatever the read size cuts through', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'kage-tr-')), 't.jsonl')
  const typed = row('user', 'प्लीज़ merge करो 🥷'), blocks = row('user', [{ type: 'tool_result', content: 'x' }, { type: 'text', text: 'and this' }]), last = row('user', 'no newline after me')
  const noise = [row('assistant', [{ type: 'text', text: 'a "type":"user" quote' }]), row('user', [{ type: 'tool_result', content: 'y'.repeat(300) }])]
  writeFileSync(f, [noise[0], typed, noise[1], blocks, last].join('\n'))
  for (const bytes of [7, 64, 1000, undefined]) assert.deepEqual(personLines(f, bytes), [typed, blocks, last])
  assert.deepEqual(personLines(join(f, 'missing')), [])
})
test('the tail of a long file starts at its first whole line', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'kage-tr-')), 't.jsonl')
  writeFileSync(f, 'first line\nsecond\nthird\n')
  assert.deepEqual(tailLines(f, 10), ['third'])
  assert.deepEqual(tailLines(f, 1000), ['first line', 'second', 'third'])
  assert.deepEqual(tailLines(join(f, 'missing'), 10), [])
})

test('a message sent while a session worked is a person line too, in the order it came', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'kage-lines-')), 't.jsonl')
  const queued = JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'never squash' } })
  const first = JSON.stringify({ type: 'user', message: { content: 'one' } }), last = JSON.stringify({ type: 'user', message: { content: 'three' } })
  writeFileSync(f, [first, JSON.stringify({ type: 'assistant' }), queued, last].map(l => `${l}\n`).join(''))
  for (const bytes of [7, 64, undefined]) assert.deepEqual(personLines(f, bytes), [first, queued, last])
})
