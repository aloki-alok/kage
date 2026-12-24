import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeBin, claudeShell, findClaude } from '../claude-bin.ts'

const folder = (mode: number) => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-claude-'))
  writeFileSync(join(dir, 'claude'), '#!/bin/sh\n')
  chmodSync(join(dir, 'claude'), mode)
  return dir
}

test('a claude on the PATH wins, as before', () => {
  const dir = folder(0o755)
  assert.equal(findClaude({ PATH: `/nowhere:${dir}` }), join(dir, 'claude'))
})

test('with none on the PATH, the program inside the packages is used', () => {
  const found = findClaude({ PATH: '/nowhere' })
  assert.match(found ?? '', /node_modules\/@anthropic-ai\/claude-agent-sdk-[\w-]+\/claude$/)
  assert.equal(claudeBin({ PATH: '/nowhere' }), found)
})

test('a file or folder that cannot run is not a claude', () => {
  const dir = folder(0o644), empty = mkdtempSync(join(tmpdir(), 'kage-claude-'))
  mkdirSync(join(empty, 'claude'))
  assert.match(findClaude({ PATH: `${dir}:${empty}` }) ?? '', /node_modules/)
})

test('the shell line keeps the plain name when the PATH has it, and quotes the packaged one', () => {
  assert.equal(claudeShell({ PATH: folder(0o755) }), 'claude')
  assert.equal(claudeShell({ PATH: '/nowhere' }), `'${findClaude({ PATH: '/nowhere' })}'`)
})
