import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jobCarry } from '../job-carry.ts'
import { tsvRow } from '../ledgers.ts'

test('a post the app showed is carried once, in its own words, not again from the post ledger', () => {
  const past = { posts: [{ at: '2026-11-09T09:00:00Z', channel: '', ts: '', words: 'build is green' }], closing: '' }
  const tsv = tsvRow(['2026-11-09T09:00:01Z', 'mac', '1.5', 'app', 'mac:m1', 'j1'])
  const { text } = jobCarry(tsv, 'mac:m1#j1', 'j1', past, 5, 500)
  assert.deepEqual(text.split('\n').slice(1), ['> build is green (2026-11-09T09:00:00Z)'])
})
