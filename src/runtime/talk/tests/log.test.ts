import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openTalkLog } from '../log.ts'

test('a talk leaves one private file with a line for each thing that happened', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'kage-')), 'log')
  const log = openTalkLog(dir, 'abcd1234-xyz')
  log('heard', { text: 'open slack', ms: 600 })
  log('task', { task: 'Open Slack' })
  const [file, ...more] = readdirSync(dir)
  assert.deepEqual(more, [])
  assert.equal(statSync(join(dir, file!)).mode & 0o777, 0o600)
  const lines = readFileSync(join(dir, file!), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { what: string; at: string })
  assert.deepEqual(lines.map(l => l.what), ['heard', 'task'])
  assert.ok(Date.parse(lines[0]!.at))
})

test('a log older than 30 days goes when a new talk starts, and nothing else does', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-')), old = new Date(Date.now() - 31 * 86_400_000)
  for (const f of ['old.jsonl', 'new.jsonl', 'notes.txt']) writeFileSync(join(dir, f), '')
  utimesSync(join(dir, 'old.jsonl'), old, old)
  utimesSync(join(dir, 'notes.txt'), old, old)
  openTalkLog(dir, 'abcd1234-xyz')('heard', {})
  assert.deepEqual(readdirSync(dir).filter(f => !f.includes('abcd1234')).sort(), ['new.jsonl', 'notes.txt'])
})

test('a log that cannot be written never stops the talk', () => {
  assert.doesNotThrow(() => openTalkLog('/dev/null/nowhere', 'abcd1234-xyz')('heard', {}))
})
