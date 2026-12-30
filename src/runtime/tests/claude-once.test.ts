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

test('a helper process that keeps the output open does not hold the caller past the kill', { timeout: 20_000 }, async () => {
  const dir = mkdtempSync(`${tmpdir()}/kage-once-`), path = process.env.PATH
  writeFileSync(`${dir}/claude`, "#!/bin/sh\ntrap '' TERM\nsleep 9 &\nwait\n", { mode: 0o755 })
  process.env.PATH = `${dir}:${path}`
  try {
    const from = Date.now()
    await assert.rejects(claudeOnce({ model: 'haiku', system: 's', prompt: 'p', cwd: dir, tools: '', timeoutMs: 200 }), /claude exited/)
    assert.ok(Date.now() - from < 6000, `${Date.now() - from} ms`)
  } finally { process.env.PATH = path }
})

test('a claude that ends before it reads a long prompt fails the call, not the hub', { timeout: 15_000 }, async () => {
  const dir = mkdtempSync(`${tmpdir()}/kage-once-`), path = process.env.PATH
  writeFileSync(`${dir}/claude`, '#!/bin/sh\nexec <&-\nexit 1\n', { mode: 0o755 })
  process.env.PATH = `${dir}:${path}`
  try {
    await assert.rejects(claudeOnce({ model: 'haiku', system: 's', prompt: 'p'.repeat(2_000_000), cwd: dir, tools: '' }), /claude exited 1/)
  } finally { process.env.PATH = path }
})
