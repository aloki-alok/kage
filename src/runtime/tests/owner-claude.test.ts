import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ownerClaude } from '../owner-claude.ts'

test("the owner's Claude Code model, effort, permission rules and user MCP servers are read from their home, or CLAUDE_CONFIG_DIR (#506)", () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-owner-claude-'))
  mkdirSync(join(home, '.claude'))
  writeFileSync(join(home, '.claude/settings.json'), JSON.stringify({ model: 'opus[1m]', effortLevel: 'high', permissions: { defaultMode: 'auto', allow: ['Bash(ls:*)'] }, env: { SECRET: 'x' } }))
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: { linear: { command: 'linear-mcp' } }, projects: {} }))
  assert.deepEqual(ownerClaude({ HOME: home }), { model: 'opus[1m]', effort: 'high', mcp: { linear: { command: 'linear-mcp' } }, permissions: { defaultMode: 'auto', allow: ['Bash(ls:*)'] } })
  const other = mkdtempSync(join(tmpdir(), 'kage-claude-dir-'))
  writeFileSync(join(other, 'settings.json'), JSON.stringify({ model: 'sonnet' }))
  assert.deepEqual(ownerClaude({ HOME: home, CLAUDE_CONFIG_DIR: other }), { model: 'sonnet', effort: undefined, mcp: {}, permissions: {} })
  assert.deepEqual(ownerClaude({ HOME: join(home, 'missing') }), { model: undefined, effort: undefined, mcp: {}, permissions: {} })
  writeFileSync(join(home, '.claude/settings.json'), 'null')
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: ['linear'] }))
  assert.deepEqual(ownerClaude({ HOME: home }), { model: undefined, effort: undefined, mcp: {}, permissions: {} })
})

test("the folder's own MCP servers come too when a folder is named: the owner's private ones, and the shared ones the owner said yes to", () => {
  const home = mkdtempSync(join(tmpdir(), 'kage-owner-mcp-')), folder = join(home, 'work')
  const put = (file: string, o: object) => { mkdirSync(join(home, file, '..'), { recursive: true }); writeFileSync(join(home, file), JSON.stringify(o)) }
  const mcp = (cwd?: string) => ownerClaude({ HOME: home }, cwd).mcp
  put('.claude.json', { mcpServers: { linear: { command: 'user' }, notes: { command: 'user' } }, projects: { [folder]: { mcpServers: { linear: { command: 'private' } } } } })
  put('work/.mcp.json', { mcpServers: { linear: { command: 'shared' }, notes: { command: 'shared' }, files: { command: 'shared' } } })
  const user = { linear: { command: 'user' }, notes: { command: 'user' } }
  assert.deepEqual(mcp(), user)
  assert.deepEqual(mcp(folder), { ...user, linear: { command: 'private' } })
  put('work/.claude/settings.local.json', { enabledMcpjsonServers: ['notes', 'files'], disabledMcpjsonServers: ['files'] })
  assert.deepEqual(mcp(folder), { linear: { command: 'private' }, notes: { command: 'shared' } })
  put('work/.claude/settings.local.json', {})
  put('.claude/settings.json', { enableAllProjectMcpServers: true })
  assert.deepEqual(mcp(folder), { linear: { command: 'private' }, notes: { command: 'shared' }, files: { command: 'shared' } })
})
