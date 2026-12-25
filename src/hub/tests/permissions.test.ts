import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../../runtime/store.ts'
import { hubPermissions } from '../permissions.ts'
import type { Config } from '../../core/config.ts'

const allowing = (dir: string, file: string, ...allow: string[]) => {
  mkdirSync(join(dir, '.claude'), { recursive: true })
  writeFileSync(join(dir, '.claude', file), JSON.stringify({ permissions: { allow } }))
}

test('the list reads the settings file and every Claude Code settings file a session loads', () => {
  const HOME = mkdtempSync(join(tmpdir(), 'kage-home-')), cwd = mkdtempSync(join(tmpdir(), 'kage-cwd-'))
  allowing(HOME, 'settings.json', 'Bash(ls)')
  allowing(cwd, 'settings.json', 'Bash(ls)', 'Bash(make)')
  allowing(cwd, 'settings.local.json', 'Bash(npm test)')
  const config = { sharedTools: ['mcp__x__read'], dbRead: { teammateRoutes: ['orders'] }, people: { teammates: [{ user: 'UTEST0001', trusted: true }, { user: 'UTEST0002' }], agents: [{ app: 'UTESTAPP1' }] }, connectors: { github: { app: { id: 1, slug: 'kage-test' }, approve: {}, fix: { mode: 'on' } } } } as unknown as Config
  const hub = hubPermissions({ store: openStore(':memory:'), kagelets: { allowed: () => [], held: () => [], asks: () => [], measured: () => [] } as unknown as Parameters<typeof hubPermissions>[0]['kagelets'], relay: () => ({ refused: '' }), placeOf: () => '#ops', config: () => config, cwd, env: { HOME } })
  assert.deepEqual(hub.list().map(p => [p.what, p.source]), [
    ['Teammates’ tasks can use X: read', 'Set in config.json, sharedTools'],
    ['Teammates’ tasks can read the orders database', 'Set in config.json, dbRead.teammateRoutes'],
    ['Trusted teammate', 'Set in config.json, people.teammates'],
    ['Trusted app UTESTAPP1 can give Kage tasks', 'Set in config.json, people.agents'],
    ['Kage approves pull requests that pass your policy', 'Set in config.json, connectors.github.approve'],
    ['Kage pushes fixes to your stuck pull requests', 'Set in config.json, connectors.github.fix'],
    ['Claude Code runs Bash(ls) without asking', 'Set in your Claude Code settings.json and .claude/settings.json, permissions.allow'],
    ['Claude Code runs Bash(make) without asking', 'Set in .claude/settings.json, permissions.allow'],
    ['Claude Code runs Bash(npm test) without asking', 'Set in .claude/settings.local.json, permissions.allow'],
  ])
})

test('GitHub settings with no GitHub app behind them allow nothing, so they are not listed', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kage-cwd-'))
  const config = { connectors: { github: { approve: {}, fix: { mode: 'on' } } } } as unknown as Config
  const hub = hubPermissions({ store: openStore(':memory:'), kagelets: { allowed: () => [], held: () => [], asks: () => [], measured: () => [] } as unknown as Parameters<typeof hubPermissions>[0]['kagelets'], relay: () => ({ refused: '' }), placeOf: k => k, config: () => config, cwd, env: { HOME: cwd } })
  assert.deepEqual(hub.list(), [])
})
