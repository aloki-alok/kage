import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { markClaudeTokenSaved, readClaudeLogin } from '../claude-login.ts'

test('a token kage login saved reads back with the day it was saved, so Kage can count its year', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-claude-login-'))
  const savedAt = Date.parse('2026-12-13T08:00:00Z')
  markClaudeTokenSaved(dir, savedAt)
  assert.deepEqual(await readClaudeLogin({ dir, hasToken: true }), { kind: 'token', savedAt })
  assert.equal(statSync(join(dir, 'claude-token-saved')).mode & 0o777, 0o600)
})

test('a token with no saved day reads as undated, never as fresh', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-claude-login-'))
  assert.deepEqual(await readClaudeLogin({ dir, hasToken: true }), { kind: 'token' })
})
