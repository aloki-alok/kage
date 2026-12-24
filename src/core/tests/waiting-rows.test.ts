import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tsvRow, waitingRows } from '../ledgers.ts'

test('waiting rows show open asks newest first, with their display place and public fields', () => {
  const old = '2026-11-28T02:00:00.000Z'
  const recent = '2026-11-28T03:00:00.000Z'
  const tsv = [
    [old, 'open', 'C0TEST1:2.2', 'https://x.test/a', 'Ship it?'],
    [old, 'open', 'old', '', 'Already answered'],
    [recent, 'answered', 'old'],
    [recent, 'open', 'dm', '', 'Review it?', 'prod-read', 'fixture'],
  ].map(tsvRow).join('')
  assert.deepEqual(waitingRows(tsv, key => key === 'dm' ? 'DM with Kage' : '#test'), [
    { when: recent, place: 'DM with Kage', thread: 'dm', what: 'Review it?', link: '' },
    { when: old, place: '#test', thread: 'C0TEST1:2.2', what: 'Ship it?', link: 'https://x.test/a' },
  ])
})
