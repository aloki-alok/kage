import assert from 'node:assert/strict'
import { test } from 'node:test'
import { permissionRows } from '../permissions.ts'

const none = { lines: [], allowed: [], standing: {}, relay: [], shared: [], teammateDb: [], claude: [], times: {}, placeOf: () => '#ops' }

test('a tool name reads as its server and action, and keeps its exact name', () => {
  const rows = permissionRows({
    ...none,
    standing: { mcp__linear__create_comment: 7 },
    shared: ['mcp__claude_ai_Google_Drive__search_files', 'mcp__linear__*'],
    claude: ['Bash(npm test:*)'],
  })
  assert.deepEqual(rows.map(r => [r.what, r.tool]), [
    ['Automations can use Linear: create comment without asking', 'mcp__linear__create_comment'],
    ['Teammates’ tasks can use Google Drive: search files', 'mcp__claude_ai_Google_Drive__search_files'],
    ['Teammates’ tasks can use every Linear tool', 'mcp__linear__*'],
    ['Claude Code runs Bash(npm test:*) without asking', undefined],
  ])
})

test('a grant added from a terminal says so in plain words', () => {
  const rows = permissionRows({
    ...none,
    lines: [{ id: 1, who: 'U1', kind: 'step', reach: 'deploy', answer: 'yes', once: false, link: 'kage trust add', at: '2026-12-01T00:00:00Z', state: 'live' } as never],
    relay: ['C1'],
  })
  assert.deepEqual(rows.map(r => r.source), ['Added in the terminal', 'Added in the terminal'])
})
