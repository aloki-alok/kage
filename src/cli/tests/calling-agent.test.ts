import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callingAgent } from '../calling-agent.ts'

test('a shell that a coding agent runs names the agent, and the terminal of a person names none', () => {
  assert.equal(callingAgent({}), undefined)
  assert.equal(callingAgent({ CLAUDECODE: '', TERM: 'xterm' }), undefined)
  assert.equal(callingAgent({ CLAUDECODE: '1' }), 'claude-code')
  for (const name of ['CODEX_THREAD_ID', 'CODEX_SANDBOX', 'CODEX_CI']) assert.equal(callingAgent({ CLAUDECODE: '1', [name]: 'x' }), 'codex')
  assert.equal(callingAgent({ CURSOR_AGENT: '1' }), 'cursor')
  assert.equal(callingAgent({ GEMINI_CLI: '1' }), 'gemini')
  assert.equal(callingAgent({ OPENCODE: '1' }), 'opencode')
  assert.equal(callingAgent({ AI_AGENT: 'some-new-tool' }), 'other')
})

test('a Kage session is not a guest: its own rules decide what it may run', () => {
  for (const name of ['KAGE_THREAD', 'KAGE_SESSION']) assert.equal(callingAgent({ CLAUDECODE: '1', [name]: 'dm' }), undefined)
})
