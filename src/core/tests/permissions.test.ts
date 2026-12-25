import assert from 'node:assert/strict'
import { test } from 'node:test'
import { permissionRows, type Grants } from '../permissions.ts'

const none: Grants = { lines: [], allowed: [], held: [], asks: [], measured: [], standing: {}, relay: [], shared: [], teammateDb: [], trusted: [], apps: [], github: [], claude: [], times: {}, placeOf: () => '#ops' }
const rowsOf = (g: Grants) => permissionRows(g).map(l => l.row)

const sample: { [K in Exclude<keyof Grants, 'times' | 'placeOf'>]: Grants[K] } = {
  lines: [{ id: 'T1', who: 'U1', kind: 'step', reach: 'deploy', answer: 'yes', once: false, link: '', at: '2026-12-01T00:00:00Z', state: 'live' }],
  allowed: [{ name: 'a', command: 'make' }], held: [{ name: 'a', tools: ['mcp__x__post'] }], asks: [{ name: 'a', list: 'people', id: 'U1' }],
  measured: [{ of: 'job', name: 'j', command: './n.sh', inFile: false }], standing: { mcp__x__post: 1 }, relay: ['C1'], shared: ['mcp__x__read'],
  teammateDb: ['orders'], trusted: ['U1'], apps: ['UAPP'], github: ['approve'], claude: [{ rule: 'Bash(ls)', file: 'settings.json' }],
}

test('every kind of grant gets a row', () => {
  for (const [kind, value] of Object.entries(sample)) assert.equal(permissionRows({ ...none, [kind]: value }).length, 1, kind)
})

test('a tool name reads as its server and action, and keeps its exact name', () => {
  const rows = rowsOf({
    ...none,
    standing: { mcp__linear__create_comment: 7 },
    shared: ['mcp__claude_ai_Google_Drive__search_files', 'mcp__linear__*'],
    claude: [{ rule: 'Bash(npm test:*)', file: 'settings.json' }],
  })
  assert.deepEqual(rows.map(r => [r.what, r.tool]), [
    ['Automations can use Linear: create comment without asking', 'mcp__linear__create_comment'],
    ['Teammates’ tasks can use Google Drive: search files', 'mcp__claude_ai_Google_Drive__search_files'],
    ['Teammates’ tasks can use every Linear tool', 'mcp__linear__*'],
    ['Claude Code runs Bash(npm test:*) without asking', undefined],
  ])
})

test('a grant added from a terminal says so in plain words', () => {
  const rows = rowsOf({
    ...none,
    lines: [{ id: 'T1', who: 'U1', kind: 'step', reach: 'deploy', answer: 'yes', once: false, link: 'kage trust add', at: '2026-12-01T00:00:00Z', state: 'live' }],
    relay: ['C1'],
  })
  assert.deepEqual(rows.map(r => r.source), ['Added in the terminal', 'Added in the terminal'])
})
