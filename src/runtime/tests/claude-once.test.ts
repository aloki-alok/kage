import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { claudeOnce } from '../claude-once.ts'

test('a call that ignores the polite stop at its time limit is killed, so its caller hears back', { timeout: 15_000 }, async () => {
  const dir = mkdtempSync(`${tmpdir()}/kage-once-`), path = process.env.PATH
  writeFileSync(`${dir}/claude`, "#!/bin/sh\ntrap '' TERM\nexec sleep 30\n", { mode: 0o755 })
  process.env.PATH = `${dir}:${path}`
  try {
    await assert.rejects(claudeOnce({ model: 'haiku', system: 's', prompt: 'p', cwd: dir, tools: '', timeoutMs: 200 }), /claude exited/)
  } finally { process.env.PATH = path }
})
